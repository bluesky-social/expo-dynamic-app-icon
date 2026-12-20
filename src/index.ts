import ExpoDynamicAppIconModule from "./ExpoDynamicAppIconModule";

/**
 * Augment this interface to narrow `IconName` to the icons in your config
 * plugin:
 *
 * ```ts
 * declare module "@bsky.app/expo-dynamic-app-icon" {
 *   interface Register {
 *     iconName: "dark" | "classic";
 *   }
 * }
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface Register {}

export type IconName = Register extends { iconName: infer T extends string }
  ? T
  : string;

/**
 * Switches to an alternate app icon.
 *
 * Rejects with `ERR_APP_ICON_NOT_FOUND` if the icon isn't in the build,
 * `ERR_APP_ICON_UNSUPPORTED` if the device can't change icons, or
 * `ERR_APP_ICON_FAILED` if the OS refused.
 *
 * On iOS this resolves once the icon has changed, and the system shows an
 * alert saying so.
 *
 * On Android, if the app was opened from the icon being replaced, the switch
 * waits until the app goes to the background, because Android closes the
 * app's screens when the icon they were opened from is disabled. `getAppIcon`
 * reports the new icon straight away.
 */
export function setAppIconAsync(name: IconName): Promise<void> {
  return ExpoDynamicAppIconModule.setAppIconAsync(name);
}

/**
 * Switches back to the primary app icon. Behaves like `setAppIconAsync`, and
 * resolves without doing anything if the primary icon is already in use.
 */
export function resetAppIconAsync(): Promise<void> {
  return ExpoDynamicAppIconModule.resetAppIconAsync();
}

/**
 * Returns the current alternate icon, or `null` for the primary icon. Cheap
 * enough to call during render.
 */
export function getAppIcon(): IconName | null {
  return ExpoDynamicAppIconModule.getAppIcon() as IconName | null;
}

/**
 * Like `getAppIcon`, but reads the icon off the JavaScript thread.
 */
export function getAppIconAsync(): Promise<IconName | null> {
  return ExpoDynamicAppIconModule.getAppIconAsync() as Promise<IconName | null>;
}
