import { NativeModule, requireNativeModule } from "expo";

declare class ExpoDynamicAppIconModule extends NativeModule {
  setAppIcon(name: string): Promise<void>;
  resetAppIcon(): Promise<void>;
  getAppIcon(): Promise<string | null>;
}

export default requireNativeModule<ExpoDynamicAppIconModule>(
  "ExpoDynamicAppIcon"
);
