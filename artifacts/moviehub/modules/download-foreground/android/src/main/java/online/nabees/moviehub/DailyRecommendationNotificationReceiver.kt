package online.nabees.moviehub

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.Calendar
import java.util.TimeZone

class DailyRecommendationNotificationReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    if (intent?.action != DailyRecommendationNotificationScheduler.ACTION_DELIVER) return
    if (!DailyRecommendationNotificationScheduler.isEnabled(context)) return

    DailyRecommendationNotificationScheduler.scheduleNext(context)
    val pendingResult = goAsync()
    Thread {
      try {
        val pick = DailyRecommendationNotificationScheduler.currentPick(context) ?: return@Thread
        DailyRecommendationNotificationScheduler.show(context, pick)
      } catch (_: Exception) {
        // Notifications must never crash the app process; text-only content is the safe fallback.
      } finally {
        pendingResult.finish()
      }
    }.start()
  }
}

class DailyRecommendationBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    when (intent?.action) {
      Intent.ACTION_BOOT_COMPLETED,
      Intent.ACTION_MY_PACKAGE_REPLACED,
      Intent.ACTION_TIME_CHANGED,
      Intent.ACTION_TIMEZONE_CHANGED -> DailyRecommendationNotificationScheduler.scheduleNext(context)
    }
  }
}

internal object DailyRecommendationNotificationScheduler {
  const val ACTION_DELIVER = "online.nabees.moviehub.action.DAILY_RECOMMENDATION"
  const val CHANNEL_ID = "daily-recommendations"

  private const val PREFERENCES = "moviehub-daily-recommendation-notification"
  private const val KEY_ENABLED = "enabled"
  private const val KEY_PICKS = "picks"
  private const val KEY_HOUR = "hour"
  private const val KEY_MINUTE = "minute"
  private const val ALARM_REQUEST_CODE = 9517
  private const val NOTIFICATION_ID = 9518
  private const val MAX_IMAGE_BYTES = 4 * 1024 * 1024
  private const val MILLIS_PER_DAY = 86_400_000L

  fun update(context: Context, picksJson: String, hour: Int, minute: Int) {
    val picks = JSONArray(picksJson)
    if (picks.length() == 0) {
      cancel(context)
      return
    }
    require(hour in 0..23 && minute in 0..59) { "Invalid local notification time." }
    context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).edit()
      .putBoolean(KEY_ENABLED, true)
      .putString(KEY_PICKS, picks.toString())
      .putInt(KEY_HOUR, hour)
      .putInt(KEY_MINUTE, minute)
      .apply()
    ensureChannel(context)
    scheduleNext(context)
  }

  fun cancel(context: Context) {
    val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    alarmManager.cancel(alarmPendingIntent(context))
    alarmPendingIntent(context).cancel()
    context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).edit()
      .putBoolean(KEY_ENABLED, false)
      .remove(KEY_PICKS)
      .apply()
    NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID)
  }

  fun isEnabled(context: Context): Boolean =
    context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).getBoolean(KEY_ENABLED, false)

  fun scheduleNext(context: Context) {
    val preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
    if (!preferences.getBoolean(KEY_ENABLED, false) || preferences.getString(KEY_PICKS, null).isNullOrBlank()) return
    val hour = preferences.getInt(KEY_HOUR, 9).coerceIn(0, 23)
    val minute = preferences.getInt(KEY_MINUTE, 0).coerceIn(0, 59)
    val trigger = Calendar.getInstance().apply {
      set(Calendar.HOUR_OF_DAY, hour)
      set(Calendar.MINUTE, minute)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
      if (timeInMillis <= System.currentTimeMillis()) add(Calendar.DAY_OF_YEAR, 1)
    }
    val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    alarmManager.set(
      AlarmManager.RTC_WAKEUP,
      trigger.timeInMillis,
      alarmPendingIntent(context),
    )
  }

  fun currentPick(context: Context): JSONObject? {
    val raw = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).getString(KEY_PICKS, null)
      ?: return null
    val picks = JSONArray(raw)
    if (picks.length() == 0) return null
    val local = Calendar.getInstance()
    val utcDate = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
      clear()
      set(local.get(Calendar.YEAR), local.get(Calendar.MONTH), local.get(Calendar.DAY_OF_MONTH), 0, 0, 0)
    }
    val daySeed = utcDate.timeInMillis / MILLIS_PER_DAY
    val count = picks.length()
    val index = ((daySeed % count) + count) % count
    return picks.optJSONObject(index.toInt())
  }

  fun show(context: Context, pick: JSONObject) {
    if (!isEnabled(context) || !hasNotificationPermission(context)) return
    ensureChannel(context)

    val title = safeText(pick.optString("title"), "Today's movie pick", 160)
    val body = safeText(pick.optString("description"), "A daily movie pick selected for you.", 420)
    val bitmap = loadPoster(pick.optString("imageUrl"))
    val builder = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(notificationIcon(context))
      .setContentTitle(title)
      .setContentText(body)
      .setSubText("TODAY'S PICK FOR YOU")
      .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
      .setPriority(NotificationCompat.PRIORITY_DEFAULT)
      .setAutoCancel(true)
      .setOnlyAlertOnce(false)
      .setColor(0xFFE41111.toInt())
      .setContentIntent(openDailyPicksIntent(context))

    if (bitmap != null) {
      builder.setLargeIcon(bitmap)
        .setStyle(
          NotificationCompat.BigPictureStyle()
            .bigPicture(bitmap)
            .setSummaryText(body)
            .bigLargeIcon(null as Bitmap?),
        )
    } else {
      builder.setStyle(NotificationCompat.BigTextStyle().bigText(body))
    }

    try {
      NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, builder.build())
    } catch (_: SecurityException) {
      // Notification permission may have been revoked after the alarm was scheduled.
    }
  }

  private fun alarmPendingIntent(context: Context): PendingIntent {
    val intent = Intent(context, DailyRecommendationNotificationReceiver::class.java)
      .setAction(ACTION_DELIVER)
    return PendingIntent.getBroadcast(
      context,
      ALARM_REQUEST_CODE,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  private fun openDailyPicksIntent(context: Context): PendingIntent? {
    val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    launchIntent.action = Intent.ACTION_VIEW
    launchIntent.data = Uri.parse("moviehub://daily-picks")
    launchIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    return PendingIntent.getActivity(
      context,
      NOTIFICATION_ID,
      launchIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  private fun ensureChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    val channel = NotificationChannel(
      CHANNEL_ID,
      "Daily movie picks",
      NotificationManager.IMPORTANCE_DEFAULT,
    ).apply {
      description = "Personalized movie posters and daily picks"
      setSound(null, null)
      enableVibration(false)
    }
    manager.createNotificationChannel(channel)
  }

  private fun notificationIcon(context: Context): Int {
    val icon = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
    if (icon != 0) return icon
    val launcher = context.resources.getIdentifier("ic_launcher", "mipmap", context.packageName)
    return if (launcher != 0) launcher else android.R.drawable.ic_menu_info_details
  }

  private fun hasNotificationPermission(context: Context): Boolean =
    Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(
      context,
      Manifest.permission.POST_NOTIFICATIONS,
    ) == PackageManager.PERMISSION_GRANTED

  private fun safeText(value: String, fallback: String, maxLength: Int): String {
    val cleaned = value
      .replace(Regex("<[^>]*>"), " ")
      .replace(Regex("https?://\\S+", RegexOption.IGNORE_CASE), "")
      .replace(Regex("\\s+"), " ")
      .trim()
      .take(maxLength)
    return cleaned.ifBlank { fallback }
  }

  private fun loadPoster(imageUrl: String): Bitmap? {
    if (!imageUrl.startsWith("https://", ignoreCase = true)) return null
    var connection: HttpURLConnection? = null
    return try {
      connection = URL(imageUrl).openConnection() as HttpURLConnection
      connection.connectTimeout = 5_000
      connection.readTimeout = 5_000
      connection.instanceFollowRedirects = true
      connection.setRequestProperty("User-Agent", "NabeesMoviehub/1.0")
      if (
        connection.responseCode !in 200..299
        || !connection.url.protocol.equals("https", ignoreCase = true)
        || connection.contentLengthLong > MAX_IMAGE_BYTES
      ) return null
      val output = ByteArrayOutputStream()
      connection.inputStream.use { input ->
        val buffer = ByteArray(8192)
        var total = 0
        while (true) {
          val read = input.read(buffer)
          if (read < 0) break
          total += read
          if (total > MAX_IMAGE_BYTES) return null
          output.write(buffer, 0, read)
        }
      }
      val bytes = output.toByteArray()
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
      var sampleSize = 1
      while (bounds.outWidth / sampleSize > 1200 || bounds.outHeight / sampleSize > 1200) {
        sampleSize *= 2
      }
      BitmapFactory.decodeByteArray(
        bytes,
        0,
        bytes.size,
        BitmapFactory.Options().apply { inSampleSize = sampleSize },
      )
    } catch (_: Exception) {
      null
    } finally {
      connection?.disconnect()
    }
  }
}
