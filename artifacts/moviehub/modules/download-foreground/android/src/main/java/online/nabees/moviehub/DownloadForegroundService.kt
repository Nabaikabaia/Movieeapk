package online.nabees.moviehub

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class DownloadForegroundService : Service() {
  companion object {
    const val ACTION_START = "online.nabees.moviehub.download.START"
    const val ACTION_PAUSE = "online.nabees.moviehub.download.PAUSE"
    const val ACTION_CANCEL = "online.nabees.moviehub.download.CANCEL"
    const val ACTION_ID = "downloadId"
    const val CHANNEL_ID = "download-progress"
    private const val NOTIFICATION_ID = 4721
    private const val STORAGE_CRITICAL_BYTES = 150L * 1024 * 1024
    @Volatile var isRunning = false
      private set
  }

  private val executor = Executors.newSingleThreadExecutor()
  private val queuedIds = LinkedHashSet<String>()
  private val stopRequests = mutableMapOf<String, String>()
  @Volatile private var currentId: String? = null
  @Volatile private var activeConnection: HttpURLConnection? = null
  @Volatile private var destroyed = false

  override fun onCreate() {
    super.onCreate()
    isRunning = true
    ensureChannel()
    startForeground(NOTIFICATION_ID, buildNotification(null))
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_START -> {
        val transfer = intent.getStringExtra("transfer")?.let { runCatching { JSONObject(it) }.getOrNull() }
        if (transfer != null) {
          val id = transfer.optString("id")
          if (id.isNotBlank() && id != currentId) {
            transfer.put("state", "queued")
            transfer.put("error", JSONObject.NULL)
            DownloadTransferStore.save(this, transfer)
            enqueue(id)
          }
        }
      }
      ACTION_PAUSE, ACTION_CANCEL -> {
        val id = intent.getStringExtra(ACTION_ID).orEmpty()
        val reason = if (intent.action == ACTION_CANCEL) "cancelled" else intent.getStringExtra("pauseReason") ?: "user"
        if (id.isNotBlank()) {
          if (reason == "cancelled" && DownloadTransferStore.get(this, id) == null) {
            intent.getStringExtra("path")?.takeIf { it.isNotBlank() }?.let { File(it).delete() }
          } else requestStop(id, reason)
        }
        executor.execute { runQueue() }
      }
      else -> restoreQueuedTransfers()
    }
    return START_STICKY
  }

  private fun enqueue(id: String) {
    synchronized(queuedIds) {
      if (id == currentId || !queuedIds.add(id)) return
    }
    emitState(id)
    executor.execute { runQueue() }
  }

  private fun restoreQueuedTransfers() {
    DownloadTransferStore.all(this).forEach { transfer ->
      if (transfer.optString("state") == "queued" || transfer.optString("state") == "downloading") {
        transfer.put("state", "queued")
        DownloadTransferStore.save(this, transfer)
        enqueue(transfer.optString("id"))
      }
    }
  }

  private fun runQueue() {
    while (!destroyed) {
      val id = synchronized(queuedIds) {
        val next = queuedIds.firstOrNull()
        if (next != null) queuedIds.remove(next)
        next
      } ?: break
      currentId = id
      val transfer = DownloadTransferStore.get(this, id)
      if (transfer != null) {
        val requested = synchronized(stopRequests) { stopRequests.remove(id) }
        if (requested != null) finishStopped(transfer, requested)
        else executeTransfer(transfer)
      }
      currentId = null
    }
    if (!destroyed && currentId == null) {
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf()
    }
  }

  private fun executeTransfer(transfer: JSONObject) {
    val id = transfer.optString("id")
    val file = File(transfer.optString("path"))
    val headers = runCatching { JSONObject(transfer.optString("headers", "{}")) }.getOrDefault(JSONObject())
    var offset = if (file.exists()) file.length() else 0L
    transfer.put("state", "downloading")
    transfer.put("bytes", offset)
    transfer.put("pauseReason", JSONObject.NULL)
    transfer.put("error", JSONObject.NULL)
    DownloadTransferStore.save(this, transfer)
    emitState(id)
    updateForeground(transfer)

    try {
      val blockedNetwork = currentNetworkReason(transfer.optString("networkConstraint"))
      if (blockedNetwork != null) {
        finishStopped(transfer, blockedNetwork, offset)
        return
      }
      val connection = (URL(transfer.getString("url")).openConnection() as HttpURLConnection).apply {
        connectTimeout = 30_000
        readTimeout = 30_000
        instanceFollowRedirects = true
        requestMethod = "GET"
        val names = headers.keys()
        while (names.hasNext()) {
          val name = names.next()
          setRequestProperty(name, headers.optString(name))
        }
        if (offset > 0) setRequestProperty("Range", "bytes=$offset-")
      }
      activeConnection = connection
      connection.connect()
      val status = connection.responseCode
      val total: Long
      if (offset > 0) {
        val range = connection.getHeaderField("Content-Range").orEmpty()
        val match = Regex("^bytes (\\d+)-(\\d+)/(\\d+|\\*)$", RegexOption.IGNORE_CASE).matchEntire(range)
        val rangeStart = match?.groupValues?.get(1)?.toLongOrNull()
        val rangeEnd = match?.groupValues?.get(2)?.toLongOrNull()
        val rangeTotal = match?.groupValues?.get(3)?.toLongOrNull()
        val rangeLength = if (rangeStart != null && rangeEnd != null) rangeEnd - rangeStart + 1 else -1
        if (status != HttpURLConnection.HTTP_PARTIAL || rangeStart != offset || rangeEnd == null
          || rangeTotal == null || rangeEnd < rangeStart || rangeTotal <= rangeEnd
          || (connection.contentLengthLong >= 0 && connection.contentLengthLong != rangeLength)) {
          throw IllegalStateException("The source did not confirm a safe partial download. Restarting will begin at zero.")
        }
        total = rangeTotal
      } else {
        if (status !in 200..299) throw IllegalStateException("The download server returned an error.")
        total = connection.contentLengthLong
      }
      transfer.put("total", total)
      FileOutputStream(file, offset > 0).use { output ->
        connection.inputStream.use { input ->
          val buffer = ByteArray(64 * 1024)
          var lastNotice = 0L
          var lastNetworkCheck = 0L
          while (true) {
            val stop = synchronized(stopRequests) { stopRequests[id] }
            if (stop != null) {
              output.flush()
              finishStopped(transfer, stop, file.length())
              return
            }
            val now = System.currentTimeMillis()
            if (now - lastNetworkCheck >= 2_000) {
              val availableBytes = file.parentFile?.usableSpace ?: filesDir.usableSpace
              if (availableBytes <= STORAGE_CRITICAL_BYTES) {
                output.flush()
                finishStopped(transfer, "storage", file.length())
                return
              }
              val blocked = currentNetworkReason(transfer.optString("networkConstraint"))
              if (blocked != null) {
                synchronized(stopRequests) { stopRequests[id] = blocked }
                activeConnection?.disconnect()
                throw java.io.IOException("The selected download network is unavailable.")
              }
              lastNetworkCheck = now
            }
            val count = input.read(buffer)
            if (count < 0) break
            output.write(buffer, 0, count)
            offset += count
            transfer.put("bytes", offset)
            DownloadTransferStore.save(this, transfer)
            if (now - lastNotice >= 1_000) {
              updateForeground(transfer)
              emitState(id)
              lastNotice = now
            }
          }
        }
      }
      transfer.put("state", "complete")
      transfer.put("bytes", file.length())
      transfer.put("total", if (total > 0) total else file.length())
      DownloadTransferStore.save(this, transfer)
      emitState(id)
    } catch (error: Exception) {
      val requested = synchronized(stopRequests) { stopRequests.remove(id) }
      if (requested != null) finishStopped(transfer, requested, file.length())
      else {
        val networkReason = currentNetworkReason(transfer.optString("networkConstraint"))
        transfer.put("state", if (networkReason != null) "paused" else "error")
        transfer.put("bytes", file.length())
        transfer.put("pauseReason", networkReason ?: JSONObject.NULL)
        transfer.put("error", if (networkReason == "network") "No internet connection"
          else if (networkReason == "policy") "Waiting for the selected network"
          else error.message ?: "Download stopped. Try again.")
        DownloadTransferStore.save(this, transfer)
        emitState(id)
      }
    } finally {
      activeConnection?.disconnect()
      activeConnection = null
    }
  }

  private fun requestStop(id: String, reason: String) {
    val transfer = DownloadTransferStore.get(this, id) ?: return
    synchronized(stopRequests) { stopRequests[id] = reason }
    if (id == currentId) activeConnection?.disconnect()
    else {
      synchronized(queuedIds) { queuedIds.remove(id) }
      finishStopped(transfer, reason, File(transfer.optString("path")).length())
    }
  }

  private fun finishStopped(transfer: JSONObject, reason: String, bytes: Long = File(transfer.optString("path")).length()) {
    val id = transfer.optString("id")
    synchronized(stopRequests) { stopRequests.remove(id) }
    if (reason == "cancelled") {
      File(transfer.optString("path")).delete()
      transfer.put("state", "cancelled")
      transfer.put("bytes", 0)
      transfer.put("total", 0)
      transfer.put("pauseReason", JSONObject.NULL)
      transfer.put("error", JSONObject.NULL)
    } else {
      transfer.put("state", "paused")
      transfer.put("bytes", bytes)
      transfer.put("pauseReason", reason)
       transfer.put("error", when (reason) {
         "user" -> JSONObject.NULL
         "network" -> "No internet connection"
         "storage" -> "Your phone is almost out of space. The download was stopped safely. Free space before resuming; the saved partial is kept when possible."
         else -> "Waiting for the selected network"
       })
    }
    DownloadTransferStore.save(this, transfer)
    emitState(id)
  }

  private fun currentNetworkReason(constraint: String): String? {
    val manager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val network = manager.activeNetwork ?: return "network"
    val capabilities = manager.getNetworkCapabilities(network) ?: return "network"
    if (!capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) return "network"
    if (constraint == "wifi" && !capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return "policy"
    if (constraint == "cellular" && !capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) return "policy"
    return null
  }

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(CHANNEL_ID, "Download progress", NotificationManager.IMPORTANCE_LOW).apply {
        description = "Shows active video download progress and controls."
        setSound(null, null)
        enableVibration(false)
      }
      getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }
  }

  private fun updateForeground(transfer: JSONObject) {
    getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, buildNotification(transfer))
  }

  private fun buildNotification(transfer: JSONObject?): Notification {
    val id = transfer?.optString("id").orEmpty()
    val title = transfer?.optString("title")?.takeIf { it.isNotBlank() } ?: "Moviehub downloads"
    val bytes = transfer?.optLong("bytes", 0) ?: 0
    val total = transfer?.optLong("total", 0) ?: 0
    val percent = if (total > 0) ((bytes * 100 / total).coerceIn(0, 100)).toInt() else 0
    val launch = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_UPDATE_CURRENT or immutableFlag())
    }
    val notification = NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(R.drawable.notification_icon)
      .setContentTitle(if (transfer == null) "Moviehub downloads" else "Downloading $title")
      .setContentText(if (transfer == null) "Preparing download" else if (total > 0) "$percent% · ${formatBytes(bytes)} of ${formatBytes(total)}" else "${formatBytes(bytes)} downloaded")
      .setContentIntent(launch)
      .setOnlyAlertOnce(true)
      .setOngoing(true)
      .setCategory(NotificationCompat.CATEGORY_PROGRESS)
      .setProgress(if (total > 0) 100 else 0, percent, total <= 0)
    if (id.isNotBlank()) {
      notification.addAction(0, "Pause", serviceAction(ACTION_PAUSE, id, id.hashCode() * 2))
      notification.addAction(0, "Cancel", serviceAction(ACTION_CANCEL, id, id.hashCode() * 2 + 1))
    }
    return notification.build()
  }

  private fun serviceAction(action: String, id: String, requestCode: Int): PendingIntent {
    val intent = Intent(this, DownloadForegroundService::class.java).setAction(action).putExtra(ACTION_ID, id)
    return PendingIntent.getService(this, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT or immutableFlag())
  }

  private fun immutableFlag(): Int = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
  private fun formatBytes(bytes: Long): String = when {
    bytes >= 1024L * 1024 * 1024 -> String.format("%.1f GB", bytes / (1024.0 * 1024 * 1024))
    bytes >= 1024L * 1024 -> String.format("%.0f MB", bytes / (1024.0 * 1024))
    else -> String.format("%.0f KB", bytes / 1024.0)
  }

  private fun emitState(id: String) = DownloadForegroundModule.emitState(id)
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onDestroy() {
    destroyed = true
    isRunning = false
    activeConnection?.disconnect()
    executor.shutdownNow()
    super.onDestroy()
  }
}
