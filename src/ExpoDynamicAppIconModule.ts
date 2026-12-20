import { NativeModule, requireNativeModule } from "expo";

declare class ExpoDynamicAppIconModule extends NativeModule {
  setAppIconAsync(name: string): Promise<void>;
  resetAppIconAsync(): Promise<void>;
  getAppIcon(): string | null;
  getAppIconImage(name: string | null, dark: boolean): string | null;
}

export default requireNativeModule<ExpoDynamicAppIconModule>(
  "ExpoDynamicAppIcon"
);
