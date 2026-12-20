import { ConfigPlugin, createRunOncePlugin } from "expo/config-plugins";

import { withAndroidDynamicAppIcons } from "./android";
import { withIosDynamicAppIcons } from "./ios";
import { DynamicAppIconProps, resolveIcons } from "./props";

export type {
  AndroidAdaptiveIcon,
  DynamicAppIconProps,
  IconConfig,
} from "./props";

const pkg = require("../../package.json");

const withDynamicAppIcon: ConfigPlugin<DynamicAppIconProps | void> = (
  config,
  props
) => {
  const icons = resolveIcons(props);
  config = withAndroidDynamicAppIcons(config, icons);
  config = withIosDynamicAppIcons(config, icons);
  return config;
};

export default createRunOncePlugin(withDynamicAppIcon, pkg.name, pkg.version);
