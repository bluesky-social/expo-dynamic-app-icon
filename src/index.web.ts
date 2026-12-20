import { UnavailabilityError } from "expo";

import type { IconName } from "./index";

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

export async function getAppIconAsync(): Promise<IconName | null> {
  throw new UnavailabilityError("ExpoDynamicAppIcon", "getAppIconAsync");
}
