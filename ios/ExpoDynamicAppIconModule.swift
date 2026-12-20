import ExpoModulesCore
import UIKit

@ExpoModule("ExpoDynamicAppIcon")
public final class ExpoDynamicAppIconModule: Module {
  @JS
  func getAppIcon() -> String? {
    CurrentAppIcon.name
  }

  @JS
  func getAppIconImage(name: String?, dark: Bool) -> String? {
    AppIconPreviews.uri(for: name, dark: dark)
  }

  @JS("setAppIconAsync")
  @MainActor
  func setAppIcon(name: String) async throws {
    try await changeIcon(to: name)
  }

  @JS("resetAppIconAsync")
  @MainActor
  func resetAppIcon() async throws {
    try await changeIcon(to: nil)
  }

  @MainActor
  private func changeIcon(to name: String?) async throws {
    let app = UIApplication.shared

    // iOS shows the "icon changed" alert even when nothing changes.
    if app.alternateIconName == name {
      return
    }
    guard app.supportsAlternateIcons else {
      throw AppIconException.unsupported()
    }
    if let name, !Self.alternateIconNames().contains(name) {
      throw AppIconException.notFound(name)
    }

    defer { CurrentAppIcon.name = app.alternateIconName }
    do {
      try await app.setAlternateIconName(name)
    } catch {
      throw AppIconException.failed(error)
    }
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
