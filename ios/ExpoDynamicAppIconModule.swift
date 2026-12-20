import ExpoModulesCore
import UIKit

public class ExpoDynamicAppIconModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ExpoDynamicAppIcon")

    // UIApplication is main-thread only, so both functions run on the main queue.
    AsyncFunction("getAppIcon") { () -> String? in
      MainActor.assumeIsolated {
        UIApplication.shared.alternateIconName
      }
    }
    .runOnQueue(.main)

    AsyncFunction("setAppIcon") { (name: String?, promise: Promise) in
      MainActor.assumeIsolated {
        let app = UIApplication.shared

        guard app.supportsAlternateIcons else {
          promise.reject(AppIconException.unsupported())
          return
        }
        if let name, !Self.alternateIconNames().contains(name) {
          promise.reject(AppIconException.notFound(name))
          return
        }
        // iOS shows the "icon changed" alert even when nothing changes.
        if app.alternateIconName == name {
          promise.resolve()
          return
        }

        app.setAlternateIconName(name) { error in
          if let error {
            promise.reject(AppIconException.failed(error))
          } else {
            promise.resolve()
          }
        }
      }
    }
    .runOnQueue(.main)
  }

  // actool writes these into the built Info.plist from
  // ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES.
  private static func alternateIconNames() -> Set<String> {
    let info = Bundle.main.infoDictionary ?? [:]
    var names = Set<String>()
    for key in ["CFBundleIcons", "CFBundleIcons~ipad"] {
      if let icons = info[key] as? [String: Any],
        let alternates = icons["CFBundleAlternateIcons"] as? [String: Any]
      {
        names.formUnion(alternates.keys)
      }
    }
    return names
  }
}

enum AppIconException {
  static func unsupported() -> Exception {
    Exception(
      name: "AppIconUnsupportedException",
      description: "This device does not support alternate app icons",
      code: "ERR_APP_ICON_UNSUPPORTED"
    )
  }

  static func notFound(_ name: String) -> Exception {
    Exception(
      name: "AppIconNotFoundException",
      description:
        "No alternate app icon named '\(name)' in this build. Check the expo-dynamic-app-icon config plugin and rebuild the app",
      code: "ERR_APP_ICON_NOT_FOUND"
    )
  }

  static func failed(_ error: Error) -> Exception {
    let exception = Exception(
      name: "AppIconFailedException",
      description: "Failed to change the app icon: \(error.localizedDescription)",
      code: "ERR_APP_ICON_FAILED"
    )
    exception.cause = error
    return exception
  }
}
