import { UnavailabilityError } from "expo";

import type { AppIconAppearance, AppIconProps } from "./AppIcon";
import type { IconName } from "./index";

export type { AppIconAppearance, AppIconProps } from "./AppIcon";
export type { IconName, Register } from "./index";

export async function setAppIconAsync(_name: IconName): Promise<void> {
  throw new UnavailabilityError("ExpoDynamicAppIcon", "setAppIconAsync");
}

export async function resetAppIconAsync(): Promise<void> {
  throw new UnavailabilityError("ExpoDynamicAppIcon", "resetAppIconAsync");
}

export function getAppIcon(): IconName | null {
  throw new UnavailabilityError("ExpoDynamicAppIcon", "getAppIcon");
}

export function getAppIconImage(
  _name: IconName | null,
  _options?: { appearance?: AppIconAppearance }
): string | null {
  throw new UnavailabilityError("ExpoDynamicAppIcon", "getAppIconImage");
}

export function AppIcon(_props: AppIconProps) {
  return null;
}
