package online.nabees.moviehub

import android.content.Context
import org.json.JSONObject

internal object DownloadTransferStore {
  private const val PREFERENCES = "moviehub_download_transfers"
  private const val PREFIX = "transfer:"

  fun save(context: Context, transfer: JSONObject) {
    context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
      .edit()
      .putString(PREFIX + transfer.getString("id"), transfer.toString())
      .apply()
  }

  fun get(context: Context, id: String): JSONObject? {
    val value = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
      .getString(PREFIX + id, null) ?: return null
    return runCatching { JSONObject(value) }.getOrNull()
  }

  fun all(context: Context): List<JSONObject> {
    return context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
      .all
      .filterKeys { it.startsWith(PREFIX) }
      .values
      .mapNotNull { value -> (value as? String)?.let { runCatching { JSONObject(it) }.getOrNull() } }
  }
}
