package online.nabees.moviehub

import android.content.ClipData
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import java.io.File

class MoviehubDownloadShareModule(
  private val context: ReactApplicationContext,
) : ReactContextBaseJavaModule(context) {
  override fun getName() = "MoviehubDownloadShare"

  @ReactMethod
  fun shareFiles(fileUris: ReadableArray, dialogTitle: String, promise: Promise) {
    try {
      val activity = context.currentActivity
        ?: throw IllegalStateException("Open Moviehub before sharing downloaded videos.")
      val files = (0 until fileUris.size())
        .mapNotNull { index -> fileUris.getString(index) }
        .distinct()
        .map(::checkedDownloadFile)
      if (files.isEmpty()) throw IllegalArgumentException("No completed video files are available to share.")

      val authority = "${context.packageName}.moviehub.downloadshare"
      val contentUris = files.map { file ->
        FileProvider.getUriForFile(context, authority, file)
      }
      val sendIntent = Intent(
        if (contentUris.size == 1) Intent.ACTION_SEND else Intent.ACTION_SEND_MULTIPLE,
      ).apply {
        type = "video/*"
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (contentUris.size == 1) {
          putExtra(Intent.EXTRA_STREAM, contentUris.first())
        } else {
          putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(contentUris))
        }
        clipData = ClipData.newUri(
          context.contentResolver,
          dialogTitle.ifBlank { "Moviehub videos" },
          contentUris.first(),
        ).also { clip ->
          contentUris.drop(1).forEach { uri -> clip.addItem(ClipData.Item(uri)) }
        }
      }
      activity.startActivity(Intent.createChooser(sendIntent, dialogTitle.ifBlank { "Share Moviehub videos" }))
      promise.resolve(true)
    } catch (error: Exception) {
      promise.reject("DOWNLOAD_SHARE_UNAVAILABLE", error)
    }
  }

  private fun checkedDownloadFile(rawUri: String): File {
    val uri = Uri.parse(rawUri)
    require(uri.scheme == "file") { "Only app-local completed videos can be shared." }
    val path = uri.path ?: throw IllegalArgumentException("The saved video path is unavailable.")
    val file = File(path).canonicalFile
    val allowedRoots = listOfNotNull(context.filesDir, context.cacheDir, context.getExternalFilesDir(null))
      .map { it.canonicalFile }
    require(allowedRoots.any { root ->
      file.path == root.path || file.path.startsWith(root.path + File.separator)
    }) { "The selected video is not stored in Moviehub's private download folders." }
    require(file.isFile && file.canRead()) { "The selected video is no longer available on this device." }
    return file
  }
}

class MoviehubDownloadSharePackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
    listOf(MoviehubDownloadShareModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
