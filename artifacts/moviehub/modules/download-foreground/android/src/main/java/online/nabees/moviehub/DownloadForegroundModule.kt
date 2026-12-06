package online.nabees.moviehub

import android.content.Intent
import android.os.Build
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager
import org.json.JSONObject

class DownloadForegroundModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  companion object {
    @Volatile private var reactContext: ReactContext? = null

    fun emitState(id: String) {
      val activeContext = reactContext ?: return
      val transfer = DownloadTransferStore.get(activeContext, id) ?: return
      activeContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("moviehubDownloadTransfer", toWritableMap(transfer))
    }

    private fun toWritableMap(transfer: JSONObject): WritableMap {
      val map = Arguments.createMap()
      map.putString("id", transfer.optString("id"))
      map.putString("title", transfer.optString("title"))
      map.putString("state", transfer.optString("state"))
      map.putDouble("bytes", transfer.optLong("bytes", 0).toDouble())
      map.putDouble("total", transfer.optLong("total", 0).toDouble())
      map.putString("pauseReason", transfer.optString("pauseReason").takeIf { it != "null" })
      map.putString("error", transfer.optString("error").takeIf { it != "null" })
      return map
    }
  }

  init { reactContext = context }

  override fun getName() = "MoviehubDownloadForeground"

  @ReactMethod
  fun startTransfer(options: ReadableMap, promise: Promise) {
    try {
      val headers = options.getMap("headers")?.let { readableMapToJson(it) } ?: JSONObject()
      val transfer = JSONObject()
        .put("id", options.getString("id"))
        .put("title", options.getString("title"))
        .put("url", options.getString("url"))
        .put("path", options.getString("path"))
        .put("headers", headers)
        .put("networkConstraint", options.getString("networkConstraint"))
        .put("state", "queued")
        .put("bytes", 0)
        .put("total", 0)
      val intent = Intent(context, DownloadForegroundService::class.java)
        .setAction(DownloadForegroundService.ACTION_START)
        .putExtra("transfer", transfer.toString())
      startService(intent)
      promise.resolve(true)
    } catch (error: Exception) {
      promise.reject("DOWNLOAD_START_FAILED", error)
    }
  }

  @ReactMethod
  fun pauseTransfer(id: String, reason: String, promise: Promise) =
    sendAction(DownloadForegroundService.ACTION_PAUSE, id, reason, null, promise)

  @ReactMethod
  fun cancelTransfer(id: String, path: String, promise: Promise) =
    sendAction(DownloadForegroundService.ACTION_CANCEL, id, null, path, promise)

  @ReactMethod
  fun getTransfers(promise: Promise) {
    try {
      val result: WritableArray = Arguments.createArray()
      DownloadTransferStore.all(context).forEach { transfer ->
        if (transfer.optString("state") == "downloading" && !DownloadForegroundService.isRunning) {
          transfer.put("state", "paused")
          transfer.put("pauseReason", "interrupted")
          transfer.put("error", "Download paused when Moviehub stopped. Resume it to continue.")
        }
        result.pushMap(toWritableMap(transfer))
      }
      promise.resolve(result)
    } catch (error: Exception) {
      promise.reject("DOWNLOAD_STATE_FAILED", error)
    }
  }

  private fun sendAction(action: String, id: String, reason: String?, path: String?, promise: Promise) {
    try {
      val intent = Intent(context, DownloadForegroundService::class.java)
        .setAction(action)
        .putExtra(DownloadForegroundService.ACTION_ID, id)
      if (reason != null) intent.putExtra("pauseReason", reason)
      if (path != null) intent.putExtra("path", path)
      context.startService(intent)
      promise.resolve(true)
    } catch (error: Exception) {
      promise.reject("DOWNLOAD_ACTION_FAILED", error)
    }
  }

  private fun startService(intent: Intent) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent)
    else context.startService(intent)
  }

  private fun readableMapToJson(map: ReadableMap): JSONObject {
    val json = JSONObject()
    val keys = map.keySetIterator()
    while (keys.hasNextKey()) {
      val key = keys.nextKey()
      when (map.getType(key)) {
        com.facebook.react.bridge.ReadableType.String -> json.put(key, map.getString(key))
        com.facebook.react.bridge.ReadableType.Number -> json.put(key, map.getDouble(key))
        com.facebook.react.bridge.ReadableType.Boolean -> json.put(key, map.getBoolean(key))
        else -> Unit
      }
    }
    return json
  }
}

class DownloadForegroundPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext) =
    listOf(DownloadForegroundModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
