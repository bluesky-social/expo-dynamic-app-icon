import UIKit

/**
 Pictures of the icons for `getAppIconImage`, which the config plugin renders
 into the asset catalog with ictool. UIKit can't load app icons as images.
 */
enum AppIconPreviews {
  // Must match the config plugin.
  private static let assetPrefix = "DynamicAppIconPreview"

  private static let lock = NSLock()
  private static var uris: [String: String] = [:]

  /** The asset catalog can't be read as a file, so each picture is written to the caches directory once per build. */
  private static let directory: URL = {
    let root = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("expo-dynamic-app-icon", isDirectory: true)
    let build = (try? Bundle.main.executableURL?.resourceValues(forKeys: [.contentModificationDateKey]))?
      .contentModificationDate
      .map { String(Int($0.timeIntervalSince1970)) } ?? "build"
    if let stale = try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil) {
      for url in stale where url.lastPathComponent != build {
        try? FileManager.default.removeItem(at: url)
      }
    }
    return root.appendingPathComponent(build, isDirectory: true)
  }()

  static func uri(for name: String?, dark: Bool) -> String? {
    // Names become file names here. Must match the config plugin.
    if let name, name.range(of: "^[A-Za-z][A-Za-z0-9_]*$", options: .regularExpression) == nil {
      return nil
    }
    let assetName = name.map { "\(assetPrefix)-\($0)" } ?? assetPrefix
    let key = "\(assetName)-\(dark ? "dark" : "light")"
    return lock.withLock {
      let file = directory.appendingPathComponent("\(key).png")
      if let uri = uris[key], FileManager.default.fileExists(atPath: file.path) {
        return uri
      }
      let uri = write(assetName: assetName, dark: dark, to: file)
      uris[key] = uri
      return uri
    }
  }

  private static func write(assetName: String, dark: Bool, to file: URL) -> String? {
    if FileManager.default.fileExists(atPath: file.path) {
      return file.absoluteString
    }
    let traits = UITraitCollection(userInterfaceStyle: dark ? .dark : .light)
    guard let image = UIImage(named: assetName, in: .main, compatibleWith: traits),
      let data = image.pngData()
    else {
      return nil
    }
    do {
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      try data.write(to: file, options: .atomic)
    } catch {
      return nil
    }
    return file.absoluteString
  }
}
