import { compositeImagesAsync, generateImageAsync } from "@expo/image-utils";
import {
  AndroidConfig,
  ConfigPlugin,
  withAndroidManifest,
  withDangerousMod,
} from "expo/config-plugins";
import fs from "fs";
import path from "path";

import type { AndroidAdaptiveIcon, ResolvedIcon } from "./props";

type AndroidManifest = AndroidConfig.Manifest.AndroidManifest;
type IntentFilter = AndroidConfig.Manifest.ManifestIntentFilter;
type MetaData = { $: { "android:name": string; "android:value": string } };
type ActivityAlias = {
  $: Record<string, string>;
  "intent-filter"?: IntentFilter[];
  "meta-data"?: MetaData[];
};

// Must match DynamicAppIcons.kt.
export const META_ICON_NAME = "expo.modules.dynamicappicon.ICON_NAME";
export const META_DEFAULT_ICON = "expo.modules.dynamicappicon.DEFAULT_ICON";
export const META_MAIN_ACTIVITY = "expo.modules.dynamicappicon.MAIN_ACTIVITY";

const RESOURCE_PREFIX = "dynamic_app_icon_";
const DEFAULT_BACKGROUND_COLOR = "#FFFFFF";
const LEGACY_SIZE = 48;
const ADAPTIVE_SIZE = 108;
const DENSITIES = [
  { folder: "mipmap-mdpi", scale: 1 },
  { folder: "mipmap-hdpi", scale: 1.5 },
  { folder: "mipmap-xhdpi", scale: 2 },
  { folder: "mipmap-xxhdpi", scale: 3 },
  { folder: "mipmap-xxxhdpi", scale: 4 },
];

export function getResourceName(icon: ResolvedIcon) {
  return `${RESOURCE_PREFIX}${icon.name.toLowerCase()}`;
}

/*
 * v1 named aliases `${package}.MainActivity${name}`. Keeping the names means
 * a user's pick survives the upgrade, since Android remembers enabled state
 * per component name.
 */
export function getAliasName(packageName: string, icon: ResolvedIcon) {
  return `${packageName}.MainActivity${icon.name}`;
}

export function getDefaultAliasName(packageName: string) {
  return `${packageName}.DynamicAppIconDefault`;
}

function isLauncherFilter(filter: IntentFilter) {
  return (
    !!filter.action?.some(
      (a) => a.$["android:name"] === "android.intent.action.MAIN"
    ) &&
    !!filter.category?.some(
      (c) => c.$["android:name"] === "android.intent.category.LAUNCHER"
    )
  );
}

function getMetaDataNames(alias: ActivityAlias) {
  return (alias["meta-data"] ?? []).map((m) => m.$["android:name"]);
}

function isManagedAlias(alias: ActivityAlias) {
  const names = getMetaDataNames(alias);
  return names.includes(META_ICON_NAME) || names.includes(META_DEFAULT_ICON);
}

function isDefaultAlias(alias: ActivityAlias) {
  return getMetaDataNames(alias).includes(META_DEFAULT_ICON);
}

/**
 * Moves the launcher intent filter off MainActivity onto activity-aliases:
 * an enabled default alias, and a disabled alias per alternate icon.
 *
 * MainActivity keeps every other intent filter (deep links, share targets)
 * and is never disabled at runtime, so none of them depend on which icon is
 * active, or on which order config plugins add filters in.
 */
export function setIconAliases(
  manifest: AndroidManifest,
  icons: ResolvedIcon[],
  packageName: string
): AndroidManifest {
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(
    manifest
  ) as { "activity-alias"?: ActivityAlias[] };
  const mainActivity = AndroidConfig.Manifest.getMainActivityOrThrow(manifest);
  const mainActivityName = mainActivity.$["android:name"];

  const existingAliases = application["activity-alias"] ?? [];
  const previousDefault = existingAliases.find(isDefaultAlias);
  const isV1Alias = (alias: ActivityAlias) =>
    !isManagedAlias(alias) &&
    alias.$["android:targetActivity"] === mainActivityName &&
    !!alias.$["android:name"]?.startsWith(`${packageName}.MainActivity`) &&
    !!alias["intent-filter"]?.some(isLauncherFilter);
  markMainActivity(mainActivity as { "meta-data"?: MetaData[] });
  const otherAliases = existingAliases.filter(
    (alias) => !isManagedAlias(alias) && !isV1Alias(alias)
  );

  const mainFilters = mainActivity["intent-filter"] ?? [];
  let launcherFilters = mainFilters.filter(isLauncherFilter);
  if (launcherFilters.length === 0) {
    // Already moved by an earlier run of this plugin.
    launcherFilters = (previousDefault?.["intent-filter"] ?? []).filter(
      isLauncherFilter
    );
  }
  if (launcherFilters.length === 0) {
    launcherFilters = [
      {
        action: [{ $: { "android:name": "android.intent.action.MAIN" } }],
        category: [
          { $: { "android:name": "android.intent.category.LAUNCHER" } },
        ],
      },
    ];
  }
  const otherFilters = mainFilters.filter((f) => !isLauncherFilter(f));

  const androidIcons = icons.filter((icon) => icon.android);
  if (androidIcons.length === 0) {
    mainActivity["intent-filter"] = [...launcherFilters, ...otherFilters];
    setAliases(application, otherAliases);
    return manifest;
  }

  if (otherFilters.length > 0) {
    mainActivity["intent-filter"] = otherFilters;
  } else {
    delete mainActivity["intent-filter"];
  }

  // Aliases don't inherit these from their target activity.
  const inherited: Record<string, string> = {};
  for (const key of [
    "android:label",
    "android:icon",
    "android:roundIcon",
    "android:permission",
  ]) {
    const value = (mainActivity.$ as Record<string, string | undefined>)[key];
    if (value) {
      inherited[key] = value;
    }
  }

  const cloneFilters = () =>
    JSON.parse(JSON.stringify(launcherFilters)) as IntentFilter[];

  const defaultAlias: ActivityAlias = {
    $: {
      "android:name": getDefaultAliasName(packageName),
      "android:enabled": "true",
      "android:exported": "true",
      "android:targetActivity": mainActivityName,
      ...inherited,
    },
    "intent-filter": cloneFilters(),
    "meta-data": [
      { $: { "android:name": META_DEFAULT_ICON, "android:value": "true" } },
    ],
  };

  const iconAliases = androidIcons.map((icon): ActivityAlias => {
    const resource = `@mipmap/${getResourceName(icon)}`;
    return {
      $: {
        "android:name": getAliasName(packageName, icon),
        "android:enabled": "false",
        "android:exported": "true",
        "android:targetActivity": mainActivityName,
        ...inherited,
        "android:icon": resource,
        "android:roundIcon": `${resource}_round`,
      },
      "intent-filter": cloneFilters(),
      "meta-data": [
        { $: { "android:name": META_ICON_NAME, "android:value": icon.name } },
      ],
    };
  });

  setAliases(application, [...otherAliases, defaultAlias, ...iconAliases]);
  return manifest;
}

/*
 * v1 disabled MainActivity at runtime. The module re-enables the activity
 * carrying this marker, which works even if the build has no aliases left.
 */
function markMainActivity(mainActivity: { "meta-data"?: MetaData[] }) {
  const metaData = mainActivity["meta-data"] ?? [];
  if (!metaData.some((m) => m.$["android:name"] === META_MAIN_ACTIVITY)) {
    metaData.push({
      $: { "android:name": META_MAIN_ACTIVITY, "android:value": "true" },
    });
  }
  mainActivity["meta-data"] = metaData;
}

function setAliases(
  application: { "activity-alias"?: ActivityAlias[] },
  aliases: ActivityAlias[]
) {
  if (aliases.length > 0) {
    application["activity-alias"] = aliases;
  } else {
    delete application["activity-alias"];
  }
}

const withIconAliases: ConfigPlugin<ResolvedIcon[]> = (config, icons) =>
  withAndroidManifest(config, (config) => {
    const packageName = config.android?.package;
    if (!packageName) {
      throw new Error(
        "[expo-dynamic-app-icon] android.package must be set in the app config."
      );
    }
    config.modResults = setIconAliases(config.modResults, icons, packageName);
    return config;
  });

async function generateLayer(
  projectRoot: string,
  {
    src,
    size,
    backgroundColor = "transparent",
    round = false,
    cacheType,
  }: {
    src: string;
    size: number;
    backgroundColor?: string;
    round?: boolean;
    cacheType: string;
  }
) {
  const { source } = await generateImageAsync(
    { projectRoot, cacheType: `expo-dynamic-app-icon-${cacheType}` },
    {
      src: path.resolve(projectRoot, src),
      // The cache key ignores size, so the file name has to carry it.
      name: `icon_${size}.png`,
      width: size,
      height: size,
      resizeMode: "cover",
      backgroundColor,
      borderRadius: round ? size / 2 : undefined,
    }
  );
  return source;
}

/** Composites foreground over the adaptive background for Android 7 and older. */
async function generateLegacyImage(
  projectRoot: string,
  icon: string | AndroidAdaptiveIcon,
  size: number,
  round: boolean
) {
  if (typeof icon === "string") {
    return generateLayer(projectRoot, {
      src: icon,
      size,
      round,
      cacheType: round ? "legacy-round" : "legacy",
    });
  }
  const foreground = await generateLayer(projectRoot, {
    src: icon.foregroundImage,
    size,
    backgroundColor: icon.backgroundImage
      ? "transparent"
      : icon.backgroundColor ?? DEFAULT_BACKGROUND_COLOR,
    round,
    cacheType: round ? "legacy-fg-round" : "legacy-fg",
  });
  if (!icon.backgroundImage) {
    return foreground;
  }
  const background = await generateLayer(projectRoot, {
    src: icon.backgroundImage,
    size,
    round,
    cacheType: round ? "legacy-bg-round" : "legacy-bg",
  });
  return compositeImagesAsync({ foreground, background });
}

function createAdaptiveIconXml(
  icon: ResolvedIcon,
  adaptive: AndroidAdaptiveIcon
) {
  const name = getResourceName(icon);
  const background = adaptive.backgroundImage
    ? `@mipmap/${name}_background`
    : `@color/${name}_background`;
  const layers = [
    `<background android:drawable="${background}"/>`,
    `<foreground android:drawable="@mipmap/${name}_foreground"/>`,
  ];
  if (adaptive.monochromeImage) {
    layers.push(`<monochrome android:drawable="@mipmap/${name}_monochrome"/>`);
  }
  return `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    ${layers.join("\n    ")}
</adaptive-icon>
`;
}

/** Deletes everything a previous run generated. Every file shares the prefix. */
async function removeGeneratedResources(resDir: string) {
  const dirs = await fs.promises.readdir(resDir).catch(() => [] as string[]);
  for (const dir of dirs) {
    const files = await fs.promises
      .readdir(path.join(resDir, dir))
      .catch(() => [] as string[]);
    for (const file of files) {
      if (file.startsWith(RESOURCE_PREFIX)) {
        await fs.promises.rm(path.join(resDir, dir, file), { force: true });
      }
    }
  }
}

export async function writeAndroidResources(
  projectRoot: string,
  resDir: string,
  icons: ResolvedIcon[]
) {
  await removeGeneratedResources(resDir);

  const colors: string[] = [];

  for (const icon of icons) {
    const android = icon.android;
    if (!android) continue;
    const name = getResourceName(icon);

    for (const { folder, scale } of DENSITIES) {
      const dir = path.join(resDir, folder);
      await fs.promises.mkdir(dir, { recursive: true });

      const legacySize = LEGACY_SIZE * scale;
      await fs.promises.writeFile(
        path.join(dir, `${name}.png`),
        await generateLegacyImage(projectRoot, android, legacySize, false)
      );
      await fs.promises.writeFile(
        path.join(dir, `${name}_round.png`),
        await generateLegacyImage(projectRoot, android, legacySize, true)
      );

      if (typeof android === "string") continue;

      const adaptiveSize = ADAPTIVE_SIZE * scale;
      await fs.promises.writeFile(
        path.join(dir, `${name}_foreground.png`),
        await generateLayer(projectRoot, {
          src: android.foregroundImage,
          size: adaptiveSize,
          cacheType: "adaptive-fg",
        })
      );
      if (android.backgroundImage) {
        await fs.promises.writeFile(
          path.join(dir, `${name}_background.png`),
          await generateLayer(projectRoot, {
            src: android.backgroundImage,
            size: adaptiveSize,
            cacheType: "adaptive-bg",
          })
        );
      }
      if (android.monochromeImage) {
        await fs.promises.writeFile(
          path.join(dir, `${name}_monochrome.png`),
          await generateLayer(projectRoot, {
            src: android.monochromeImage,
            size: adaptiveSize,
            cacheType: "adaptive-mono",
          })
        );
      }
    }

    if (typeof android === "string") continue;

    if (!android.backgroundImage) {
      colors.push(
        `    <color name="${name}_background">${
          android.backgroundColor ?? DEFAULT_BACKGROUND_COLOR
        }</color>`
      );
    }

    // On API 26+ these take over from the legacy PNGs with the same name.
    const anyDpiDir = path.join(resDir, "mipmap-anydpi-v26");
    await fs.promises.mkdir(anyDpiDir, { recursive: true });
    const xml = createAdaptiveIconXml(icon, android);
    await fs.promises.writeFile(path.join(anyDpiDir, `${name}.xml`), xml);
    await fs.promises.writeFile(path.join(anyDpiDir, `${name}_round.xml`), xml);
  }

  if (colors.length > 0) {
    const valuesDir = path.join(resDir, "values");
    await fs.promises.mkdir(valuesDir, { recursive: true });
    await fs.promises.writeFile(
      path.join(valuesDir, `${RESOURCE_PREFIX}colors.xml`),
      `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n${colors.join(
        "\n"
      )}\n</resources>\n`
    );
  }
}

const withIconResources: ConfigPlugin<ResolvedIcon[]> = (config, icons) =>
  withDangerousMod(config, [
    "android",
    async (config) => {
      const resDir = path.join(
        config.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "res"
      );
      await writeAndroidResources(config.modRequest.projectRoot, resDir, icons);
      return config;
    },
  ]);

export const withAndroidDynamicAppIcons: ConfigPlugin<ResolvedIcon[]> = (
  config,
  icons
) => {
  config = withIconAliases(config, icons);
  config = withIconResources(config, icons);
  return config;
};
