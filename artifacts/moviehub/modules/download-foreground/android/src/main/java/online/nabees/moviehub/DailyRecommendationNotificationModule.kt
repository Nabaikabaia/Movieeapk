package online.nabees.moviehub

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager

class DailyRecommendationNotificationModule(
  private val context: ReactApplicationContext,
) : ReactContextBaseJavaModule(context) {
  override fun getName() = "MoviehubDailyRecommendationNotification"

  @ReactMethod
  fun scheduleDaily(picksJson: String, hour: Double, minute: Double, promise: Promise) {
    try {
      DailyRecommendationNotificationScheduler.update(
        context,
        picksJson,
        hour.toInt(),
        minute.toInt(),
      )
      promise.resolve(true)
    } catch (error: Exception) {
      promise.reject("DAILY_RECOMMENDATION_SCHEDULE_FAILED", error)
    }
  }

  @ReactMethod
  fun cancel(promise: Promise) {
    try {
      DailyRecommendationNotificationScheduler.cancel(context)
      promise.resolve(true)
    } catch (error: Exception) {
      promise.reject("DAILY_RECOMMENDATION_CANCEL_FAILED", error)
    }
  }
}

class DailyRecommendationNotificationPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
    listOf(DailyRecommendationNotificationModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
