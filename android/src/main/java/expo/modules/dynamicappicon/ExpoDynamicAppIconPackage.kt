package expo.modules.dynamicappicon

import android.app.Activity
import android.app.Application
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Bundle
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package

class ExpoDynamicAppIconPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(object : ApplicationLifecycleListener {
      override fun onCreate(application: Application) {
        Thread({ DynamicAppIcons.reconcile(application, deferIfLive = true) }, "ExpoDynamicAppIcon").start()
        application.registerActivityLifecycleCallbacks(BackgroundObserver())
      }
    })
}

private class BackgroundObserver : Application.ActivityLifecycleCallbacks {
  private var started = 0

  override fun onActivityStarted(activity: Activity) {
    if (started++ == 0) {
      DynamicAppIcons.onAppForegrounded()
    }
  }

  override fun onActivityStopped(activity: Activity) {
    started--
    if (started == 0 && !activity.isChangingConfigurations) {
      DynamicAppIcons.onAppBackgrounded(activity.applicationContext)
    }
  }

  override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
  override fun onActivityResumed(activity: Activity) = Unit
  override fun onActivityPaused(activity: Activity) = Unit
  override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
  override fun onActivityDestroyed(activity: Activity) = Unit
}

/**
 * An update can remove the alias a user picked. The app then has no launcher
 * entry and can't be opened to reconcile on start, so do it on update too.
 */
class PackageReplacedReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
      DynamicAppIcons.reconcile(context.applicationContext, deferIfLive = false)
    }
  }
}
