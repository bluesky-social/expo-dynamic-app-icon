package expo.modules.dynamicappicon

import android.app.ActivityManager
import android.content.ComponentName
import android.content.Context
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.Bundle
import android.util.Log
import expo.modules.kotlin.exception.CodedException

private const val TAG = "ExpoDynamicAppIcon"

// Must match the config plugin.
private const val META_ICON_NAME = "expo.modules.dynamicappicon.ICON_NAME"
private const val META_DEFAULT_ICON = "expo.modules.dynamicappicon.DEFAULT_ICON"
private const val META_MAIN_ACTIVITY = "expo.modules.dynamicappicon.MAIN_ACTIVITY"

/**
 * The config plugin moves the launcher intent filter off MainActivity onto
 * activity-aliases: one enabled "default" alias, plus one disabled alias per
 * alternate icon. Switching icons enables one alias and disables the rest.
 * MainActivity itself is never disabled, so deep links, share targets and
 * explicit intents keep working whatever icon is picked.
 *
 * Android finishes every activity in a task whose launch component is
 * disabled, so if the app was opened from an alias that's being swapped out,
 * the swap waits until the app is in the background.
 */
internal object DynamicAppIcons {
  private val lock = Any()

  private class IconAlias(
    /** null for the default icon */
    val iconName: String?,
    val component: ComponentName,
    val enabledInManifest: Boolean
  )

  private class PendingChange(val iconName: String?)

  // Read without the lock, so the sync getter never waits on a binder write.
  @Volatile private var pending: PendingChange? = null
  // Written on the main thread without the lock, so app start never waits on reconcile.
  @Volatile private var inForeground = false

  fun current(context: Context): String? {
    pending?.let { return it.iconName }
    // One lookup of enabled components, so a swap in flight can't be read half done.
    return activities(context, includeDisabled = false)
      .firstNotNullOfOrNull { toIconAlias(context, it)?.iconName }
  }

  /** The icon's drawable, from its alias, or the app's icon if the plugin isn't applied. */
  @Suppress("DEPRECATION")
  fun icon(context: Context, iconName: String?): Drawable? {
    val pm = context.packageManager
    val alias = aliases(context).firstOrNull { it.iconName == iconName }
      ?: return if (iconName == null) context.applicationInfo.loadUnbadgedIcon(pm) else null
    return pm.getActivityInfo(alias.component, PackageManager.MATCH_DISABLED_COMPONENTS).loadUnbadgedIcon(pm)
  }

  fun set(context: Context, iconName: String?): Unit = synchronized(lock) {
    val pm = context.packageManager
    val aliases = aliases(context)
    // Nothing to reset if the build has no Android icons.
    if (iconName == null && aliases.isEmpty()) return
    val target = aliases.firstOrNull { it.iconName == iconName }
      ?: throw if (aliases.none { it.iconName == null }) NotConfiguredException() else IconNotFoundException(iconName)

    try {
      val defer = wouldFinishTask(context, pm, aliases, target) &&
        (inForeground || isForeignActivityOnTop(context))
      if (defer) {
        pending = PendingChange(iconName)
      } else {
        apply(pm, aliases, target)
        pending = null
      }
    } catch (e: Exception) {
      pending = null
      throw SetIconFailedException(e)
    }
  }

  fun onAppForegrounded() {
    inForeground = true
  }

  /** Called once none of the app's activities are visible. */
  fun onAppBackgrounded(context: Context): Unit = synchronized(lock) {
    inForeground = false
    val change = pending ?: return
    if (isForeignActivityOnTop(context)) {
      // Swapping now would finish our activity under, say, a photo picker.
      return
    }
    try {
      val aliases = aliases(context)
      val target = aliases.firstOrNull { it.iconName == change.iconName } ?: return
      apply(context.packageManager, aliases, target)
    } catch (e: Exception) {
      Log.e(TAG, "Failed to change the app icon", e)
    } finally {
      // Cleared after the swap, so getAppIcon never sees it half done.
      pending = null
    }
  }

  /**
   * Makes sure exactly one launcher alias is enabled, and undoes v1, which
   * disabled MainActivity itself. Runs on app start and after an app update,
   * so removing an icon from the config can't leave a user with no launcher
   * entry.
   *
   * On app start the task being launched already exists, so cleanup that
   * would finish it waits for the background like [set] does. After an
   * update the process was killed, so tasks are only recents entries.
   */
  fun reconcile(context: Context, deferIfLive: Boolean): Unit = synchronized(lock) {
    try {
      val pm = context.packageManager
      val activities = activities(context)
      for (info in activities) {
        if (info.metaData?.containsKey(META_MAIN_ACTIVITY) != true) continue
        val main = ComponentName(context.packageName, info.name)
        if (pm.getComponentEnabledSetting(main) == PackageManager.COMPONENT_ENABLED_STATE_DISABLED) {
          pm.setComponentEnabledSetting(
            main,
            PackageManager.COMPONENT_ENABLED_STATE_DEFAULT,
            PackageManager.DONT_KILL_APP
          )
        }
      }

      // A change JS already asked for wins.
      if (pending != null) return
      val aliases = activities.mapNotNull { toIconAlias(context, it) }
      val defaultAlias = aliases.firstOrNull { it.iconName == null } ?: return
      val enabled = aliases.filter { isEnabled(pm, it) }
      if (enabled.size == 1) return
      // The default alias is enabled in the manifest, so an enabled alternate
      // is the user's pick.
      val alternates = enabled.filter { it.iconName != null }
      val launchedFrom = getTaskLaunchComponents(context)
      val keep = alternates.firstOrNull { it.component.className in launchedFrom }
        ?: alternates.firstOrNull()
        ?: defaultAlias
      if (deferIfLive && wouldFinishTask(context, pm, aliases, keep)) {
        if (!isEnabled(pm, keep)) setEnabled(pm, keep, true)
        pending = PendingChange(keep.iconName)
      } else {
        apply(pm, aliases, keep)
      }
    } catch (e: Exception) {
      Log.e(TAG, "Failed to reconcile app icon state", e)
    }
  }

  private fun apply(pm: PackageManager, aliases: List<IconAlias>, target: IconAlias) {
    // Enable before disabling, so there's never a moment with no launcher entry.
    if (!isEnabled(pm, target)) {
      setEnabled(pm, target, true)
    }
    for (alias in aliases) {
      if (alias !== target && isEnabled(pm, alias)) {
        setEnabled(pm, alias, false)
      }
    }
  }

  private fun wouldFinishTask(
    context: Context,
    pm: PackageManager,
    aliases: List<IconAlias>,
    target: IconAlias
  ): Boolean {
    val launchedFrom = getTaskLaunchComponents(context)
    return aliases.any {
      it !== target && it.component.className in launchedFrom && isEnabled(pm, it)
    }
  }

  private fun getTaskInfos(context: Context): List<ActivityManager.RecentTaskInfo> {
    val activityManager = context.getSystemService(ActivityManager::class.java) ?: return emptyList()
    return activityManager.appTasks.mapNotNull {
      try {
        it.taskInfo
      } catch (e: IllegalArgumentException) {
        // The task went away while we were looking.
        null
      }
    }
  }

  private fun getTaskLaunchComponents(context: Context): Set<String> =
    getTaskInfos(context).flatMap {
      listOfNotNull(it.baseIntent?.component?.className, it.origActivity?.className)
    }.toSet()

  private fun isForeignActivityOnTop(context: Context): Boolean =
    getTaskInfos(context).any {
      val top = it.topActivity ?: return@any false
      top.packageName != context.packageName
    }

  private fun aliases(context: Context): List<IconAlias> =
    activities(context).mapNotNull { toIconAlias(context, it) }

  /** Activities and activity-aliases. */
  private fun activities(context: Context, includeDisabled: Boolean = true): List<ActivityInfo> {
    var flags = PackageManager.GET_ACTIVITIES or PackageManager.GET_META_DATA
    if (includeDisabled) flags = flags or PackageManager.MATCH_DISABLED_COMPONENTS
    val pm = context.packageManager
    val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      pm.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(flags.toLong()))
    } else {
      @Suppress("DEPRECATION")
      pm.getPackageInfo(context.packageName, flags)
    }
    return info.activities.orEmpty().toList()
  }

  private fun toIconAlias(context: Context, info: ActivityInfo): IconAlias? {
    val metaData = info.metaData ?: return null
    val iconName = when {
      metaData.containsKey(META_DEFAULT_ICON) -> null
      // aapt types meta-data values, so a name like "true" arrives as a Boolean.
      metaData.containsKey(META_ICON_NAME) -> readIconName(metaData) ?: return null
      else -> return null
    }
    return IconAlias(
      iconName = iconName,
      component = ComponentName(context.packageName, info.name),
      enabledInManifest = info.enabled
    )
  }

  @Suppress("DEPRECATION")
  private fun readIconName(metaData: Bundle): String? = metaData.get(META_ICON_NAME)?.toString()

  private fun isEnabled(pm: PackageManager, alias: IconAlias): Boolean =
    when (pm.getComponentEnabledSetting(alias.component)) {
      PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
      PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> alias.enabledInManifest
      else -> false
    }

  private fun setEnabled(pm: PackageManager, alias: IconAlias, enabled: Boolean) {
    pm.setComponentEnabledSetting(
      alias.component,
      if (enabled) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
      PackageManager.DONT_KILL_APP
    )
  }
}

internal class IconNotFoundException(name: String?) : CodedException(
  "ERR_APP_ICON_NOT_FOUND",
  "No alternate app icon named '$name' in this build. Check the expo-dynamic-app-icon config plugin and rebuild the app",
  null
)

internal class NotConfiguredException : CodedException(
  "ERR_APP_ICON_UNSUPPORTED",
  "The expo-dynamic-app-icon config plugin hasn't been applied to this build",
  null
)

internal class SetIconFailedException(cause: Throwable) : CodedException(
  "ERR_APP_ICON_FAILED",
  "Failed to change the app icon: ${cause.message}",
  cause
)
