# @bsky.app/expo-dynamic-app-icon

Change the app icon at runtime in Expo apps.

- iOS: Icon Composer (`.icon`) files, or plain PNGs, compiled by Xcode's asset catalog compiler
- Android: legacy or adaptive icons, including themed (monochrome) icons
- Your other intent filters (deep links, share targets) keep working whatever icon is picked
- An `AppIcon` component that shows icons as the home screen does, for icon pickers

Requires Expo SDK 58 or later (expo-modules-core 58.0.15+), since the native modules use the Expo Modules API 2.0. `.icon` files need Xcode 26 or later.

Upgrading from 1.x? See [Migrating from 1.x](#migrating-from-1x).

## Install

```
npx expo install @bsky.app/expo-dynamic-app-icon
```

## Configure

Add the config plugin to your app config. Each key is an icon name.

```json
{
  "plugins": [
    [
      "@bsky.app/expo-dynamic-app-icon",
      {
        "dark": {
          "ios": "./assets/icons/dark.icon",
          "android": {
            "foregroundImage": "./assets/icons/dark-foreground.png",
            "backgroundColor": "#000000",
            "monochromeImage": "./assets/icons/dark-monochrome.png"
          }
        },
        "classic": {
          "ios": "./assets/icons/classic.png",
          "android": "./assets/icons/classic.png"
        }
      }
    ]
  ]
}
```

Names must start with a letter and contain only letters, numbers and underscores. An icon can be iOS-only or Android-only.

### iOS

`ios` takes either:

- an **Icon Composer file** (`.icon`), made with Icon Composer in Xcode 26. These support the light, dark, tinted and clear appearances.
- a **1024×1024 PNG**. It's flattened onto white, since the App Store rejects icons with transparency.

The plugin adds them to the Xcode project and sets `ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES`, so Xcode generates every size and the `Info.plist` entries itself.

### Android

`android` takes either:

- a **square PNG**, used as a legacy icon. Launchers draw it shrunk inside their icon shape.
- **adaptive icon layers**, the same shape as Expo's `android.adaptiveIcon`: `foregroundImage` (required), `backgroundColor` or `backgroundImage`, and `monochromeImage` for themed icons. Use these if your main icon is adaptive, so alternates match it.

The plugin moves the launcher entry off `MainActivity` onto an `activity-alias` per icon, plus one for the default icon. Switching icons enables one alias and disables the others. `MainActivity` itself is never disabled, so deep links, share targets and explicit intents keep working.

### TypeScript

Narrow `IconName` to your icons:

```ts
import "@bsky.app/expo-dynamic-app-icon";

declare module "@bsky.app/expo-dynamic-app-icon" {
  interface Register {
    iconName: "dark" | "classic";
  }
}
```

## Use

```ts
import {
  getAppIcon,
  resetAppIconAsync,
  setAppIconAsync,
} from "@bsky.app/expo-dynamic-app-icon";

await setAppIconAsync("dark"); // switch to an alternate icon
await resetAppIconAsync(); // back to the primary icon

const icon = getAppIcon(); // "dark", or null for the primary icon
```

`getAppIcon` is synchronous and cheap enough to call during render.

`setAppIconAsync` and `resetAppIconAsync` reject with one of these codes:

| Code                       | Meaning                                                             |
| -------------------------- | ------------------------------------------------------------------- |
| `ERR_APP_ICON_NOT_FOUND`   | No icon with that name in this build. Rebuild after config changes. |
| `ERR_APP_ICON_UNSUPPORTED` | The device can't change icons, or the plugin isn't applied.         |
| `ERR_APP_ICON_FAILED`      | The OS refused the change.                                          |

The functions throw `UnavailabilityError` on web.

### Showing icons in the app

`AppIcon` shows an icon the way the home screen does, for building an icon picker:

```tsx
import { AppIcon } from "@bsky.app/expo-dynamic-app-icon";

<AppIcon name="dark" size={60} />; // name={null} for the primary icon
```

It follows the color scheme, or takes `appearance="light" | "dark"`. It renders an empty box if there's no picture of the icon. `getAppIconImage(name, { appearance })` returns the picture's file URI directly, or `null`, for use with another image component.

- **iOS** can't load app icons as images, so the plugin renders a 96pt picture of each icon at prebuild, with Icon Composer's `ictool`. That gives the real mask, glass and dark variant. `ictool` ships with Xcode 26, so the pictures are only rendered on a Mac with Xcode 26 or later. Elsewhere, prebuild warns and `AppIcon` stays empty. The primary icon gets a picture too, from `ios.icon` or else `icon`, as long as there's at least one iOS alternate icon. PNG icons get the home screen mask, and a dark variant only if `ios.icon` gives a separate `dark` PNG.
- **Android** draws the icon itself, so an adaptive icon comes out in the device's icon shape. `appearance` does nothing.

Pictures are written to the caches directory the first time each is shown after an install.

### Platform behaviour

- **iOS** changes the icon straight away and shows a system alert saying so. The app must be in the foreground. `getAppIcon` reads a copy taken at launch by an Expo app delegate subscriber, so a brownfield app that doesn't use `ExpoAppDelegate` has to forward its app delegate calls to Expo.
- **Android** closes an app's screens when the launcher icon they were opened from is disabled. So if the app was opened from the icon being replaced, the switch waits until the app goes to the background (the user leaves the app). It doesn't happen while another app's screen, like a photo picker, is on top of yours. If the app was opened some other way, such as from a deep link, the switch happens straight away. Either way the app keeps running. Only the recents entry for the old icon goes away. `getAppIcon` reports the new icon as soon as `setAppIconAsync` resolves. If the app is killed before it reaches the background, the change is lost.

### Removing an icon

You can remove icons from the config at any time. Users who had picked a removed icon go back to the primary icon: iOS handles this itself, and on Android the library re-enables the default launcher entry when the app is updated or next opened.

## Migrating from 1.x

### Config

- Expo SDK 58 or later is required.
- The array form (`["./a.png", "./b.png"]`) is gone. Use the object form.
- `prerendered` is gone. iOS has ignored `UIPrerenderedIcon` since iOS 7. Delete it.
- Image paths must be PNGs, or `.icon` files for iOS.
- Unknown options are now an error instead of being ignored.

### API

| 1.x                                                      | 2.0                                                                     |
| -------------------------------------------------------- | ----------------------------------------------------------------------- |
| `setAppIcon(name)` returned the name, or `false`         | `await setAppIconAsync(name)` resolves, or rejects with a code          |
| `setAppIcon(null)` went back to the primary icon         | `await resetAppIconAsync()`                                             |
| `getAppIcon()` returned `"DEFAULT"` for the primary icon | `getAppIcon()` returns `null`                                           |
| Types were generated into `node_modules` at prebuild     | Augment `Register` (see [TypeScript](#typescript))                      |
| Android closed the app after switching                   | The app keeps running; the switch may wait until it's in the background |

### What happens on users' devices

Icon names map to the same native names as in 1.x, so a user's pick carries over.

- **iOS**: nothing changes. The alternate icon names are the same.
- **Android**: 1.x disabled `MainActivity` itself, which broke deep links and share targets that weren't copied onto the icon aliases. On first launch (or as soon as the update installs) 2.0 re-enables `MainActivity` and makes sure exactly one launcher icon is enabled, keeping the user's pick if it still exists.

If you don't use Continuous Native Generation and commit `ios/` and `android/`, run `npx expo prebuild` once after upgrading. The plugin removes the files and `Info.plist` entries 1.x generated. Delete 1.x's generated `mipmap-*/<name>.png` and `<name>_round.png` files by hand: 2.0 names its files `dynamic_app_icon_*`.

---

Forked from [expo-dynamic-app-icon](https://github.com/outsung/expo-dynamic-app-icon) by outsung.
