import { NativeModule, requireNativeModule } from "expo";

declare class ExpoDynamicAppIconModule extends NativeModule {
  setAppIconAsync(name: string): Promise<void>;
  resetAppIconAsync(): Promise<void>;
  getAppIcon(): string | null;
  getAppIconAsync(): Promise<string | null>;
}

export default requireNativeModule<ExpoDynamicAppIconModule>(
  "ExpoDynamicAppIcon"
);
