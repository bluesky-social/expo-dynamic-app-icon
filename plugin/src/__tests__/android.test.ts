import { AndroidConfig } from "expo/config-plugins";
import fs from "fs";
import os from "os";
import path from "path";

import {
  META_DEFAULT_ICON,
  META_ICON_NAME,
  META_MAIN_ACTIVITY,
  setIconAliases,
  writeAndroidResources,
} from "../android";
import { resolveIcons } from "../props";

type Manifest = AndroidConfig.Manifest.AndroidManifest;

const PACKAGE = "com.example.app";

const launcherFilter = () => ({
  action: [{ $: { "android:name": "android.intent.action.MAIN" } }],
  category: [{ $: { "android:name": "android.intent.category.LAUNCHER" } }],
});

const deepLinkFilter = () => ({
  action: [{ $: { "android:name": "android.intent.action.VIEW" } }],
  data: [{ $: { "android:scheme": "example" } }],
});

const shareFilter = () => ({
  action: [{ $: { "android:name": "android.intent.action.SEND" } }],
  data: [{ $: { "android:mimeType": "image/*" } }],
});

function createManifest(): Manifest {
  return {
    manifest: {
      $: { "xmlns:android": "http://schemas.android.com/apk/res/android" },
      application: [
        {
          $: { "android:name": ".MainApplication" },
          activity: [
            {
              $: {
                "android:name": ".MainActivity",
                "android:label": "@string/app_name",
                "android:exported": "true",
              },
              "intent-filter": [launcherFilter(), deepLinkFilter()],
            },
          ],
        },
      ],
    },
  } as Manifest;
}

const icons = resolveIcons({
  dark: { android: "./dark.png" },
  classic: { ios: "./classic.icon" },
});

function getApp(manifest: Manifest) {
  return manifest.manifest.application![0] as any;
}

describe(setIconAliases, () => {
  it("moves only the launcher filter onto aliases", () => {
    const manifest = setIconAliases(createManifest(), icons, PACKAGE);
    const app = getApp(manifest);

    expect(app.activity[0]["intent-filter"]).toEqual([deepLinkFilter()]);
    expect(app["activity-alias"]).toEqual([
      {
        $: {
          "android:name": `${PACKAGE}.DynamicAppIconDefault`,
          "android:enabled": "true",
          "android:exported": "true",
          "android:targetActivity": ".MainActivity",
          "android:label": "@string/app_name",
        },
        "intent-filter": [launcherFilter()],
        "meta-data": [
          { $: { "android:name": META_DEFAULT_ICON, "android:value": "true" } },
        ],
      },
      {
        $: {
          "android:name": `${PACKAGE}.MainActivitydark`,
          "android:enabled": "false",
          "android:exported": "true",
          "android:targetActivity": ".MainActivity",
          "android:label": "@string/app_name",
          "android:icon": "@mipmap/dynamic_app_icon_dark",
          "android:roundIcon": "@mipmap/dynamic_app_icon_dark_round",
        },
        "intent-filter": [launcherFilter()],
        "meta-data": [
          { $: { "android:name": META_ICON_NAME, "android:value": "dark" } },
        ],
      },
    ]);
  });

  it("leaves share and deep link filters on MainActivity", () => {
    const manifest = createManifest();
    getApp(manifest).activity[0]["intent-filter"].push(shareFilter());

    const app = getApp(setIconAliases(manifest, icons, PACKAGE));
    expect(app.activity[0]["intent-filter"]).toEqual([
      deepLinkFilter(),
      shareFilter(),
    ]);
    for (const alias of app["activity-alias"]) {
      expect(alias["intent-filter"]).toEqual([launcherFilter()]);
    }
  });

  it("is idempotent", () => {
    const once = setIconAliases(createManifest(), icons, PACKAGE);
    const onceJson = JSON.stringify(once);
    const twice = setIconAliases(once, icons, PACKAGE);
    expect(JSON.stringify(twice)).toEqual(onceJson);
  });

  it("replaces v1 aliases and leaves unrelated ones alone", () => {
    const manifest = createManifest();
    const unrelated = {
      $: {
        "android:name": `${PACKAGE}.ShareAlias`,
        "android:targetActivity": ".MainActivity",
      },
    };
    const unrelatedWithPrefix = {
      $: {
        "android:name": `${PACKAGE}.MainActivityShare`,
        "android:targetActivity": ".MainActivity",
      },
      "intent-filter": [shareFilter()],
    };
    getApp(manifest)["activity-alias"] = [
      {
        $: {
          "android:name": `${PACKAGE}.MainActivityold`,
          "android:enabled": "false",
          "android:targetActivity": ".MainActivity",
          "android:icon": "@mipmap/old",
        },
        "intent-filter": [launcherFilter(), deepLinkFilter()],
      },
      unrelated,
      unrelatedWithPrefix,
    ];

    const names = getApp(setIconAliases(manifest, icons, PACKAGE))[
      "activity-alias"
    ].map((a: any) => a.$["android:name"]);
    expect(names).toEqual([
      `${PACKAGE}.ShareAlias`,
      `${PACKAGE}.MainActivityShare`,
      `${PACKAGE}.DynamicAppIconDefault`,
      `${PACKAGE}.MainActivitydark`,
    ]);
  });

  it("marks MainActivity once, with or without Android icons", () => {
    const marker = {
      $: { "android:name": META_MAIN_ACTIVITY, "android:value": "true" },
    };
    const twice = setIconAliases(
      setIconAliases(createManifest(), icons, PACKAGE),
      icons,
      PACKAGE
    );
    expect(getApp(twice).activity[0]["meta-data"]).toEqual([marker]);

    const iosOnly = setIconAliases(
      createManifest(),
      resolveIcons({ x: { ios: "./x.png" } }),
      PACKAGE
    );
    expect(getApp(iosOnly).activity[0]["meta-data"]).toEqual([marker]);
  });

  it("copies MainActivity's permission onto the aliases", () => {
    const manifest = createManifest();
    getApp(manifest).activity[0].$["android:permission"] = "com.example.P";
    const aliases = getApp(setIconAliases(manifest, icons, PACKAGE))[
      "activity-alias"
    ];
    for (const alias of aliases) {
      expect(alias.$["android:permission"]).toBe("com.example.P");
    }
  });

  it("puts the launcher filter back when there are no Android icons", () => {
    const withIcons = setIconAliases(createManifest(), icons, PACKAGE);
    const app = getApp(
      setIconAliases(
        withIcons,
        resolveIcons({ x: { ios: "./x.png" } }),
        PACKAGE
      )
    );
    expect(app.activity[0]["intent-filter"]).toEqual([
      launcherFilter(),
      deepLinkFilter(),
    ]);
    expect(app["activity-alias"]).toBeUndefined();
  });

  it("keeps Android TV launcher categories", () => {
    const manifest = createManifest();
    const tvFilter = launcherFilter();
    tvFilter.category.push({
      $: { "android:name": "android.intent.category.LEANBACK_LAUNCHER" },
    });
    getApp(manifest).activity[0]["intent-filter"][0] = tvFilter;

    const app = getApp(setIconAliases(manifest, icons, PACKAGE));
    expect(app["activity-alias"][1]["intent-filter"]).toEqual([tvFilter]);
  });
});

describe(writeAndroidResources, () => {
  let projectRoot: string;
  let resDir: string;

  // image-utils caches under projectRoot, so share one across tests
  beforeAll(async () => {
    projectRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "dai-android-")
    );
    resDir = path.join(projectRoot, "res");
    await fs.promises.copyFile(
      path.join(__dirname, "fixtures", "icon.png"),
      path.join(projectRoot, "icon.png")
    );
  });

  beforeEach(async () => {
    await fs.promises.rm(resDir, { recursive: true, force: true });
  });

  afterAll(async () => {
    await fs.promises.rm(projectRoot, { recursive: true, force: true });
  });

  async function readSize(file: string) {
    const png = await fs.promises.readFile(path.join(resDir, file));
    return png.readUInt32BE(16);
  }

  it("writes legacy icons at 48dp and adaptive layers at 108dp", async () => {
    await writeAndroidResources(
      projectRoot,
      resDir,
      resolveIcons({
        legacy: { android: "./icon.png" },
        Adaptive: {
          android: {
            foregroundImage: "./icon.png",
            backgroundColor: "#112233",
            monochromeImage: "./icon.png",
          },
        },
      })
    );

    expect(await readSize("mipmap-mdpi/dynamic_app_icon_legacy.png")).toBe(48);
    expect(
      await readSize("mipmap-xxxhdpi/dynamic_app_icon_legacy_round.png")
    ).toBe(192);
    expect(
      fs.existsSync(
        path.join(resDir, "mipmap-anydpi-v26/dynamic_app_icon_legacy.xml")
      )
    ).toBe(false);

    expect(await readSize("mipmap-hdpi/dynamic_app_icon_adaptive.png")).toBe(
      72
    );
    expect(
      await readSize("mipmap-xxxhdpi/dynamic_app_icon_adaptive_foreground.png")
    ).toBe(432);
    expect(
      await readSize("mipmap-mdpi/dynamic_app_icon_adaptive_monochrome.png")
    ).toBe(108);
    expect(
      await fs.promises.readFile(
        path.join(resDir, "mipmap-anydpi-v26/dynamic_app_icon_adaptive.xml"),
        "utf8"
      )
    ).toContain(
      '<monochrome android:drawable="@mipmap/dynamic_app_icon_adaptive_monochrome"/>'
    );
    expect(
      await fs.promises.readFile(
        path.join(resDir, "values/dynamic_app_icon_colors.xml"),
        "utf8"
      )
    ).toContain(
      '<color name="dynamic_app_icon_adaptive_background">#112233</color>'
    );
  });

  it("removes resources for icons that are gone, and nothing else", async () => {
    await writeAndroidResources(
      projectRoot,
      resDir,
      resolveIcons({ old: { android: "./icon.png" } })
    );
    const appIcon = path.join(resDir, "mipmap-mdpi", "ic_launcher.png");
    await fs.promises.writeFile(appIcon, "");

    await writeAndroidResources(projectRoot, resDir, []);

    expect(
      fs.existsSync(path.join(resDir, "mipmap-mdpi/dynamic_app_icon_old.png"))
    ).toBe(false);
    expect(fs.existsSync(appIcon)).toBe(true);
  });
});
