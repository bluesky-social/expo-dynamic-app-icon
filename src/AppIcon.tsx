import {
  Appearance,
  Image,
  type ImageProps,
  useColorScheme,
} from "react-native";

import ExpoDynamicAppIconModule from "./ExpoDynamicAppIconModule";
import type { IconName } from "./index";

export type AppIconAppearance = "light" | "dark";

/**
 * Returns a file URI for a picture of the icon as the home screen shows it, or
 * `null` if there isn't one. Pass `null` for the primary icon. Cheap enough to
 * call during render.
 *
 * On iOS the config plugin renders the pictures at build time with Xcode's
 * ictool, which needs Xcode 26 or later. `appearance` picks the light or dark
 * picture, and defaults to the current color scheme.
 *
 * On Android the picture is drawn from the icon itself, in the device's icon
 * shape. `appearance` does nothing there.
 */
export function getAppIconImage(
  name: IconName | null,
  { appearance }: { appearance?: AppIconAppearance } = {}
): string | null {
  return ExpoDynamicAppIconModule.getAppIconImage(
    name,
    (appearance ?? Appearance.getColorScheme()) === "dark"
  );
}

export type AppIconProps = Omit<ImageProps, "source" | "src" | "srcSet"> & {
  /** `null` for the primary icon. */
  name: IconName | null;
  size: number;
  /** Defaults to the current color scheme. */
  appearance?: AppIconAppearance;
};

/**
 * Shows an app icon as the home screen does. Renders nothing visible if the
 * icon has no picture, see `getAppIconImage`.
 */
export function AppIcon({
  name,
  size,
  appearance,
  style,
  ...props
}: AppIconProps) {
  const colorScheme = useColorScheme();
  const uri = getAppIconImage(name, {
    appearance: appearance ?? (colorScheme === "dark" ? "dark" : "light"),
  });
  return (
    <Image
      accessibilityIgnoresInvertColors
      {...props}
      source={uri ? { uri, width: size, height: size } : undefined}
      style={[{ width: size, height: size }, style]}
    />
  );
}
