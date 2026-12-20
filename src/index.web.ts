import { UnavailabilityError } from "expo";

import type { IconName } from "./index";

export type { IconName, Register } from "./index";

export async function setAppIcon(_name: IconName | null): Promise<void> {
  throw new UnavailabilityError("ExpoDynamicAppIcon", "setAppIcon");
}

export async function getAppIcon(): Promise<IconName | null> {
  throw new UnavailabilityError("ExpoDynamicAppIcon", "getAppIcon");
}
