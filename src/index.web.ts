import { UnavailabilityError } from "expo";

import type { IconName } from "./index";

export type { IconName, Register } from "./index";

export async function setAppIcon(_name: IconName): Promise<void> {
  throw new UnavailabilityError("ExpoDynamicAppIcon", "setAppIcon");
}

export async function resetAppIcon(): Promise<void> {
  throw new UnavailabilityError("ExpoDynamicAppIcon", "resetAppIcon");
}

export async function getAppIcon(): Promise<IconName | null> {
  throw new UnavailabilityError("ExpoDynamicAppIcon", "getAppIcon");
}
