import { IOSConfig } from "expo/config-plugins";
import fs from "fs";
import os from "os";
import path from "path";
import xcode from "xcode";

import {
  findIctool,
  getProjectFiles,
  removeV1InfoPlistIcons,
  setIconProject,
  writeIosAssets,
} from "../ios";
import { resolveIcons } from "../props";

const PROJECT_NAME = "expodynamicappiconexample";
const FIXTURES = path.join(__dirname, "fixtures");

function loadProject() {
  const project = xcode.project(path.join(FIXTURES, "project.pbxproj"));
  project.parseSync();
  return project;
}

function getAlternateIconsSetting(project: ReturnType<typeof loadProject>) {
  const [, target] = IOSConfig.Target.findNativeTargetByName(
    project,
    PROJECT_NAME
  );
  return IOSConfig.XcodeUtils.getBuildConfigurationsForListId(
    project,
    target.buildConfigurationList
  ).map(
    ([, config]) =>
      config.buildSettings.ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES
  );
}

const icons = resolveIcons({
  dark: { ios: "./dark.icon" },
  light: { ios: "./light.png" },
  androidOnly: { android: "./a.png" },
});

describe(getProjectFiles, () => {
  it("always includes the asset catalog, which holds the previews", () => {
    expect(
      getProjectFiles(resolveIcons({ dark: { ios: "./dark.icon" } }))
    ).toEqual(["dark.icon", "DynamicAppIcons.xcassets"]);
    expect(
      getProjectFiles(resolveIcons({ a: { android: "./a.png" } }))
    ).toEqual([]);
  });
});

describe(setIconProject, () => {
  it("adds .icon files and one asset catalog, and names the alternates", () => {
    const project = setIconProject(loadProject(), PROJECT_NAME, icons);
    const output = project.writeSync();

    expect(output).toContain("dark.icon in Resources");
    expect(output).toContain("DynamicAppIcons.xcassets in Resources");
    expect(output).toContain("lastKnownFileType = folder.iconcomposer.icon");
    expect(output).not.toContain("androidOnly");
    expect(getAlternateIconsSetting(project)).toEqual([
      '"dark light"',
      '"dark light"',
    ]);
  });

  it("is idempotent", () => {
    const project = setIconProject(loadProject(), PROJECT_NAME, icons);
    const once = project.writeSync();
    setIconProject(project, PROJECT_NAME, icons);
    expect(project.writeSync()).toEqual(once);
  });

  it("prunes icons that were removed, and everything when none are left", () => {
    const project = setIconProject(loadProject(), PROJECT_NAME, icons);

    setIconProject(
      project,
      PROJECT_NAME,
      resolveIcons({ light: { ios: "./l.png" } })
    );
    let output = project.writeSync();
    expect(output).not.toContain("dark.icon");
    expect(output).toContain("DynamicAppIcons.xcassets in Resources");
    expect(getAlternateIconsSetting(project)).toEqual(['"light"', '"light"']);

    setIconProject(project, PROJECT_NAME, []);
    output = project.writeSync();
    expect(output).not.toContain("DynamicAppIcons");
    expect(getAlternateIconsSetting(project)).toEqual([undefined, undefined]);
    expect(output).toEqual(loadProject().writeSync());
  });

  it("rejects an alternate named like the primary icon", () => {
    expect(() =>
      setIconProject(
        loadProject(),
        PROJECT_NAME,
        resolveIcons({ AppIcon: { ios: "./icon.png" } })
      )
    ).toThrow(/same name as the primary/);
  });

  it("removes v1's loose PNGs", () => {
    const project = loadProject();
    const groupPath = `${PROJECT_NAME}/DynamicAppIcons`;
    IOSConfig.XcodeUtils.ensureGroupRecursively(project, groupPath);
    IOSConfig.XcodeUtils.addResourceFileToGroup({
      filepath: `${groupPath}/dark-Icon-60x60@2x.png`,
      groupName: groupPath,
      project,
      isBuildFile: true,
    });
    expect(project.writeSync()).toContain("dark-Icon-60x60@2x.png");

    setIconProject(project, PROJECT_NAME, icons);
    expect(project.writeSync()).not.toContain("dark-Icon-60x60@2x.png");
  });
});

describe(removeV1InfoPlistIcons, () => {
  it("removes what v1 wrote", () => {
    const v1Icons = {
      CFBundleAlternateIcons: {
        dark: {
          CFBundleIconFiles: ["dark-Icon-60x60"],
          UIPrerenderedIcon: true,
        },
      },
      CFBundlePrimaryIcon: { CFBundleIconFiles: ["AppIcon"] },
    };
    expect(
      removeV1InfoPlistIcons({
        CFBundleName: "Example",
        CFBundleIcons: v1Icons,
        "CFBundleIcons~ipad": JSON.parse(JSON.stringify(v1Icons)),
      })
    ).toEqual({ CFBundleName: "Example" });
  });

  it("keeps alternate icons it didn't write", () => {
    const custom = { CFBundleIconFiles: ["custom"] };
    expect(
      removeV1InfoPlistIcons({
        CFBundleIcons: {
          CFBundleAlternateIcons: {
            custom,
            dark: {
              CFBundleIconFiles: ["dark-Icon-60x60"],
              UIPrerenderedIcon: false,
            },
          },
        },
      })
    ).toEqual({ CFBundleIcons: { CFBundleAlternateIcons: { custom } } });
  });

  it("keeps a primary icon it didn't write", () => {
    const primary = {
      CFBundleIconName: "Custom",
      CFBundleIconFiles: ["Custom"],
    };
    expect(
      removeV1InfoPlistIcons({
        CFBundleIcons: { CFBundlePrimaryIcon: primary },
      })
    ).toEqual({ CFBundleIcons: { CFBundlePrimaryIcon: primary } });
  });
});

describe(writeIosAssets, () => {
  let projectRoot: string;
  let iosProjectDir: string;

  // image-utils caches under projectRoot, so share one across tests
  beforeAll(async () => {
    // Without ictool, the plugin warns that it skipped the previews.
    jest.spyOn(console, "warn").mockImplementation(() => {});
    projectRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), "dai-ios-"));
    iosProjectDir = path.join(projectRoot, "ios", PROJECT_NAME);
    await fs.promises.cp(FIXTURES, projectRoot, { recursive: true });
  });

  afterAll(async () => {
    await fs.promises.rm(projectRoot, { recursive: true, force: true });
  });

  it("copies .icon files and writes an opaque 1024px appiconset", async () => {
    await writeIosAssets(
      projectRoot,
      iosProjectDir,
      resolveIcons({
        dark: { ios: "./dark.icon" },
        light: { ios: "./icon.png" },
      }),
      undefined,
      null
    );

    const outputDir = path.join(iosProjectDir, "DynamicAppIcons");
    expect(fs.existsSync(path.join(outputDir, "dark.icon", "icon.json"))).toBe(
      true
    );

    const iconSet = path.join(
      outputDir,
      "DynamicAppIcons.xcassets",
      "light.appiconset"
    );
    expect(
      JSON.parse(
        await fs.promises.readFile(path.join(iconSet, "Contents.json"), "utf8")
      ).images
    ).toEqual([
      {
        filename: "icon.png",
        idiom: "universal",
        platform: "ios",
        size: "1024x1024",
      },
    ]);
    const png = await fs.promises.readFile(path.join(iconSet, "icon.png"));
    expect(png.readUInt32BE(16)).toBe(1024);
    expect(png.readUInt32BE(20)).toBe(1024);
    // Colour type 2 is RGB with no alpha.
    expect(png[25]).toBe(2);
  });

  it("deletes previous output", async () => {
    const stale = path.join(iosProjectDir, "DynamicAppIcons", "old.icon");
    await fs.promises.mkdir(stale, { recursive: true });
    await writeIosAssets(projectRoot, iosProjectDir, [], undefined, null);
    expect(fs.existsSync(path.join(iosProjectDir, "DynamicAppIcons"))).toBe(
      false
    );
  });

  it("rejects a .icon without icon.json", async () => {
    await fs.promises.mkdir(path.join(projectRoot, "empty.icon"));
    await expect(
      writeIosAssets(
        projectRoot,
        iosProjectDir,
        resolveIcons({ dark: { ios: "./empty.icon" } }),
        undefined,
        null
      )
    ).rejects.toThrow(/not an Icon Composer file/);
  });

  it("skips previews without ictool", async () => {
    await writeIosAssets(
      projectRoot,
      iosProjectDir,
      resolveIcons({ dark: { ios: "./dark.icon" } }),
      "./dark.icon",
      null
    );
    const catalog = path.join(
      iosProjectDir,
      "DynamicAppIcons",
      "DynamicAppIcons.xcassets"
    );
    expect(await fs.promises.readdir(catalog)).toEqual(["Contents.json"]);
  });

  const ictool = findIctool();
  (ictool ? it : it.skip)(
    "renders previews with ictool, with a dark variant for .icon files",
    async () => {
      await writeIosAssets(
        projectRoot,
        iosProjectDir,
        resolveIcons({
          dark: { ios: "./dark.icon" },
          light: { ios: "./icon.png" },
        }),
        "./dark.icon",
        ictool
      );
      const catalog = path.join(
        iosProjectDir,
        "DynamicAppIcons",
        "DynamicAppIcons.xcassets"
      );
      const contents = (set: string) =>
        JSON.parse(
          fs.readFileSync(path.join(catalog, set, "Contents.json"), "utf8")
        );

      for (const set of [
        "DynamicAppIconPreview.imageset",
        "DynamicAppIconPreview-dark.imageset",
      ]) {
        expect(contents(set).images).toEqual([
          { filename: "light.png", idiom: "universal", scale: "3x" },
          {
            appearances: [{ appearance: "luminosity", value: "dark" }],
            filename: "dark.png",
            idiom: "universal",
            scale: "3x",
          },
        ]);
      }
      expect(contents("DynamicAppIconPreview-light.imageset").images).toEqual([
        { filename: "light.png", idiom: "universal", scale: "3x" },
      ]);

      const png = await fs.promises.readFile(
        path.join(catalog, "DynamicAppIconPreview-light.imageset", "light.png")
      );
      expect(png.readUInt32BE(16)).toBe(288);
      // Colour type 6 is RGBA: the corners are masked off.
      expect(png[25]).toBe(6);
    }
  );
});
