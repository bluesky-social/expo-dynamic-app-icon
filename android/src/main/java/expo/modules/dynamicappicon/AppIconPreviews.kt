package expo.modules.dynamicappicon

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import java.io.File
import kotlin.math.roundToInt

private const val PREVIEW_DP = 96
// Must match the config plugin. Names become file names here.
private val ICON_NAME = Regex("[A-Za-z][A-Za-z0-9_]*")

/**
 * Pictures of the icons for `getAppIconImage`. Drawing an adaptive icon
 * applies the device's icon shape, so it matches the launcher.
 */
internal object AppIconPreviews {
  private val uris = HashMap<String, String>()
  private var directory: File? = null

  fun uri(context: Context, iconName: String?): String? = synchronized(this) {
    if (iconName != null && !ICON_NAME.matches(iconName)) return null
    // Icon names start with a letter, so this can't clash with one.
    val key = iconName ?: "_default"
    val file = File(directory(context), "$key.png")
    // The system can clear the cache directory while the app runs.
    uris[key]?.let { if (file.isFile) return it }
    write(context, iconName, file)?.also { uris[key] = it }
  }

  private fun write(context: Context, iconName: String?, file: File): String? {
    if (file.exists()) return Uri.fromFile(file).toString()
    val drawable = DynamicAppIcons.icon(context, iconName) ?: return null
    val size = (PREVIEW_DP * context.resources.displayMetrics.density).roundToInt()
    val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    drawable.setBounds(0, 0, size, size)
    drawable.draw(Canvas(bitmap))
    return try {
      file.parentFile?.mkdirs()
      val tmp = File(file.path + ".tmp")
      val written = tmp.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
      if (written && tmp.renameTo(file)) {
        Uri.fromFile(file).toString()
      } else {
        tmp.delete()
        null
      }
    } catch (e: Exception) {
      null
    } finally {
      bitmap.recycle()
    }
  }

  // Written once per install, since an update can change the icons.
  private fun directory(context: Context): File = directory ?: run {
    val root = File(context.cacheDir, "expo-dynamic-app-icon")
    val version = context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime.toString()
    root.listFiles()?.filter { it.name != version }?.forEach { it.deleteRecursively() }
    File(root, version).also { directory = it }
  }
}
