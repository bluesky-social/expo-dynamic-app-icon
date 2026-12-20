import ExpoModulesCore
import UIKit

/**
 UIKit only reads `alternateIconName` on the main thread, and the sync getter
 runs on the JavaScript thread. Only the app itself can change its icon, so a
 copy taken at launch and updated after each change stays correct.
 */
enum CurrentAppIcon {
  private static let lock = NSLock()
  private static var _name: String?

  static var name: String? {
    get { lock.withLock { _name } }
    set { lock.withLock { _name = newValue } }
  }
}

public final class CurrentAppIconAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    CurrentAppIcon.name = application.alternateIconName
    return true
  }
}
