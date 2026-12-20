import path from "path";

export type AndroidAdaptiveIcon = {
  foregroundImage: string;
  backgroundColor?: string;
  backgroundImage?: string;
  monochromeImage?: string;
};

export type IconConfig = {
  /**
   * An Icon Composer `.icon` file, or a square PNG (1024x1024) that gets
   * flattened onto white.
   */
  ios?: string;
  /**
   * A square image for a legacy icon, or adaptive icon layers. Use adaptive
   * layers to match an adaptive primary icon and to support themed icons.
   */
  android?: string | AndroidAdaptiveIcon;
};

export type DynamicAppIconProps = Record<string, IconConfig>;

export type ResolvedIcon = {
  name: string;
  ios?: string;
  android?: string | AndroidAdaptiveIcon;
};

/*
 * Names become Android component and resource names, iOS asset names, and
 * Android meta-data values. Starting with a letter stops aapt reading a name
 * as a number.
 */
const NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;
// aapt would read these meta-data values as floats.
const RESOURCE_SUFFIXES = [
  "_round",
  "_foreground",
  "_background",
  "_monochrome",
];
const RESERVED_NAMES = new Set(["nan", "inf", "infinity"]);

const ICON_KEYS = new Set(["ios", "android"]);
const ADAPTIVE_KEYS = new Set([
  "foregroundImage",
  "backgroundColor",
  "backgroundImage",
  "monochromeImage",
]);

function fail(message: string): never {
  throw new Error(`[expo-dynamic-app-icon] ${message}`);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertString(value: unknown, where: string): asserts value is string {
  if (typeof value !== "string" || value.length === 0) {
    fail(`${where} must be a non-empty string.`);
  }
}

function assertPng(value: unknown, where: string): asserts value is string {
  assertString(value, where);
  if (path.extname(value).toLowerCase() !== ".png") {
    fail(`${where} must be a .png file, got "${value}".`);
  }
}

export function resolveIcons(props: unknown): ResolvedIcon[] {
  if (props == null) {
    return [];
  }
  if (Array.isArray(props)) {
    fail(
      "Passing an array of images was removed in 2.0. Pass an object of { [name]: { ios, android } } instead."
    );
  }
  if (!isPlainObject(props)) {
    fail("Expected an object of { [name]: { ios, android } }.");
  }

  const resourceNames = new Map<string, string>();
  const lowerNames = new Map(
    Object.keys(props).map((name) => [name.toLowerCase(), name])
  );

  return Object.entries(props).map(([name, config]) => {
    if (!NAME_PATTERN.test(name) || RESERVED_NAMES.has(name.toLowerCase())) {
      fail(
        `Invalid icon name "${name}". Names must start with a letter and contain only letters, numbers and underscores.`
      );
    }

    // Android resource names are lowercase, so "Dark" and "dark" would collide.
    const resourceName = name.toLowerCase();
    const clash = resourceNames.get(resourceName);
    if (clash) {
      fail(`Icon names "${clash}" and "${name}" differ only by case.`);
    }
    resourceNames.set(resourceName, name);

    // Android resource files are "<name>_round", "<name>_foreground" etc.
    for (const suffix of RESOURCE_SUFFIXES) {
      const other = lowerNames.get(`${resourceName}${suffix}`);
      if (other) {
        fail(
          `Icon names "${name}" and "${other}" would overwrite each other's Android resources. Rename one.`
        );
      }
    }

    if (!isPlainObject(config)) {
      fail(`Icon "${name}" must be an object of { ios, android }.`);
    }
    for (const key of Object.keys(config)) {
      if (key === "prerendered") {
        fail(
          `Icon "${name}": "prerendered" was removed in 2.0. iOS has ignored UIPrerenderedIcon since iOS 7, so delete it.`
        );
      }
      if (!ICON_KEYS.has(key)) {
        fail(`Icon "${name}" has unknown option "${key}".`);
      }
    }
    if (config.ios === undefined && config.android === undefined) {
      fail(`Icon "${name}" needs an "ios" or "android" image.`);
    }

    const icon: ResolvedIcon = { name };

    if (config.ios !== undefined) {
      assertString(config.ios, `Icon "${name}": "ios"`);
      if (path.extname(config.ios).toLowerCase() !== ".icon") {
        assertPng(config.ios, `Icon "${name}": "ios"`);
      }
      icon.ios = config.ios;
    }

    if (config.android !== undefined) {
      if (typeof config.android === "string") {
        assertPng(config.android, `Icon "${name}": "android"`);
        icon.android = config.android;
      } else if (isPlainObject(config.android)) {
        for (const key of Object.keys(config.android)) {
          if (!ADAPTIVE_KEYS.has(key)) {
            fail(`Icon "${name}": unknown adaptive icon option "${key}".`);
          }
        }
        const adaptive = config.android;
        assertPng(
          adaptive.foregroundImage,
          `Icon "${name}": "android.foregroundImage"`
        );
        for (const key of ["backgroundImage", "monochromeImage"] as const) {
          if (adaptive[key] !== undefined) {
            assertPng(adaptive[key], `Icon "${name}": "android.${key}"`);
          }
        }
        if (
          adaptive.backgroundColor !== undefined &&
          (typeof adaptive.backgroundColor !== "string" ||
            !/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(
              adaptive.backgroundColor
            ))
        ) {
          fail(
            `Icon "${name}": "android.backgroundColor" must be a hex color like #RRGGBB or #AARRGGBB.`
          );
        }
        icon.android = adaptive as AndroidAdaptiveIcon;
      } else {
        fail(
          `Icon "${name}": "android" must be an image path or an adaptive icon object.`
        );
      }
    }

    return icon;
  });
}
