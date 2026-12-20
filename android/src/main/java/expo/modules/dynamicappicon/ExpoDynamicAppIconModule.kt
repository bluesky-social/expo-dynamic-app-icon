package expo.modules.dynamicappicon

import io.github.expo.modules.v2.ExpoModule
import io.github.expo.modules.v2.JS
import io.github.expo.modules.v2.Module
import io.github.expo.modules.v2.react.androidContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@ExpoModule("ExpoDynamicAppIcon")
class ExpoDynamicAppIconModule : Module() {
  @JS
  suspend fun getAppIcon(): String? = withContext(Dispatchers.IO) {
    DynamicAppIcons.current(androidContext)
  }

  @JS
  suspend fun setAppIcon(name: String): Unit = withContext(Dispatchers.IO) {
    DynamicAppIcons.set(androidContext, name)
  }

  @JS
  suspend fun resetAppIcon(): Unit = withContext(Dispatchers.IO) {
    DynamicAppIcons.set(androidContext, null)
  }
}
