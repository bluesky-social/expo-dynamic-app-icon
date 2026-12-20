import { generateImageAsync } from "@expo/image-utils";
import {
  ConfigPlugin,
  InfoPlist,
  IOSConfig,
  WarningAggregator,
  XcodeProject,
  withDangerousMod,
  withInfoPlist,
  withXcodeProject,
} from "expo/config-plugins";
import { execFile, execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { promisify } from "util";

import type { ResolvedIcon } from "./props";

const GROUP_NAME = "DynamicAppIcons";
const ASSET_CATALOG = "DynamicAppIcons.xcassets";
const ALTERNATE_ICONS_SETTING = "ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES";
// Must match AppIconPreviews.swift.
const PREVIEW_SET = "DynamicAppIconPreview";
const PREVIEW_POINTS = 96;
const PREVIEW_SCALE = 3;

/** `ios.icon` from the app config. */
export type PrimaryIosIcon =
  | string
  | { light?: string; dark?: string; tinted?: string };

function isIconComposerFile(file: string) {
  return path.extname(file).toLowerCase() === ".icon";
}

function getIosIcons(icons: ResolvedIcon[]) {
  return icons.filter(
    (icon): icon is ResolvedIcon & { ios: string } => !!icon.ios
  );
}

/**
 * The files the Xcode project should reference, relative to the group. actool
 * names each alternate icon after its `.icon` file or `.appiconset` folder,
 * which is the name passed to setAlternateIconName. The asset catalog holds
 * PNG icons and the in-app previews.
 */
export function getProjectFiles(icons: ResolvedIcon[]) {
  const iosIcons = getIosIcons(icons);
  if (iosIcons.length === 0) {
    return [];
  }
  return [
    ...iosIcons
      .filter((icon) => isIconComposerFile(icon.ios))
      .map((icon) => `${icon.name}.icon`),
    ASSET_CATALOG,
  ];
}

export async function writeIosAssets(
  projectRoot: string,
  iosProjectDir: string,
  icons: ResolvedIcon[],
  primaryIcon?: PrimaryIosIcon,
  ictool: string | null = findIctool()
) {
  const outputDir = path.join(iosProjectDir, GROUP_NAME);
  await fs.promises.rm(outputDir, { recursive: true, force: true });

  const iosIcons = getIosIcons(icons);
  if (iosIcons.length === 0) {
    return;
  }
  const catalogDir = path.join(outputDir, ASSET_CATALOG);
  await fs.promises.mkdir(catalogDir, { recursive: true });
  await writeContents(catalogDir, {});

  const previews: { setName: string; light: string; dark?: string }[] = [];

  for (const icon of iosIcons) {
    const src = path.resolve(projectRoot, icon.ios);
    const setName = `${PREVIEW_SET}-${icon.name}`;

    if (isIconComposerFile(icon.ios)) {
      assertIconComposerFile(src, `Icon "${icon.name}": "${icon.ios}"`);
      await fs.promises.cp(src, path.join(outputDir, `${icon.name}.icon`), {
        recursive: true,
      });
      previews.push({ setName, light: src, dark: src });
      continue;
    }

    const iconSetDir = path.join(catalogDir, `${icon.name}.appiconset`);
    await fs.promises.mkdir(iconSetDir, { recursive: true });
    const iconPng = path.join(iconSetDir, "icon.png");
    await fs.promises.writeFile(
      iconPng,
      await flattenIcon(projectRoot, icon.ios)
    );
    await writeContents(iconSetDir, {
      images: [
        {
          filename: "icon.png",
          idiom: "universal",
          platform: "ios",
          size: "1024x1024",
        },
      ],
    });
    previews.push({ setName, light: iconPng });
  }

  if (!ictool) {
    WarningAggregator.addWarningIOS(
      "expo-dynamic-app-icon",
      "Skipped the in-app icon previews, because Icon Composer's ictool wasn't found. They need Xcode 26 or later."
    );
    return;
  }

  const primary = await resolvePrimaryPreview(projectRoot, primaryIcon);
  if (primary) {
    previews.push({ setName: PREVIEW_SET, ...primary });
  }

  const tmpDir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), "expo-dynamic-app-icon-")
  );
  try {
    // Settle every render before the finally block deletes their inputs.
    const results = await Promise.allSettled(
      previews.map((preview) =>
        writePreviewSet(ictool, tmpDir, catalogDir, preview)
      )
    );
    for (const result of results) {
      if (result.status === "rejected") {
        throw result.reason;
      }
    }
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
}

function assertIconComposerFile(src: string, where: string) {
  if (!fs.existsSync(path.join(src, "icon.json"))) {
    throw new Error(
      `[expo-dynamic-app-icon] ${where} is not an Icon Composer file (no icon.json inside).`
    );
  }
}

// The App Store rejects app icons with an alpha channel.
async function flattenIcon(projectRoot: string, src: string) {
  const { source } = await generateImageAsync(
    { projectRoot, cacheType: "expo-dynamic-app-icon-ios" },
    {
      src: path.resolve(projectRoot, src),
      name: "icon_1024.png",
      width: 1024,
      height: 1024,
      resizeMode: "cover",
      removeTransparency: true,
      backgroundColor: "#ffffff",
    }
  );
  return source;
}

async function writeContents(dir: string, contents: object) {
  await fs.promises.writeFile(
    path.join(dir, "Contents.json"),
    JSON.stringify(
      { ...contents, info: { author: "expo", version: 1 } },
      null,
      2
    )
  );
}

async function resolvePrimaryPreview(
  projectRoot: string,
  primaryIcon: PrimaryIosIcon | undefined
): Promise<{ light: string; dark?: string } | null> {
  if (typeof primaryIcon === "string") {
    const src = path.resolve(projectRoot, primaryIcon);
    if (isIconComposerFile(primaryIcon)) {
      assertIconComposerFile(src, `"ios.icon" ("${primaryIcon}")`);
      return { light: src, dark: src };
    }
    return { light: src };
  }
  if (primaryIcon?.light) {
    return {
      light: path.resolve(projectRoot, primaryIcon.light),
      dark: primaryIcon.dark && path.resolve(projectRoot, primaryIcon.dark),
    };
  }
  return null;
}

/**
 * Xcode doesn't put ictool on the PATH, but ships it inside Icon Composer
 * from Xcode 26.
 */
export function findIctool(): string | null {
  if (process.platform !== "darwin") {
    return null;
  }
  try {
    const developerDir = execFileSync("xcode-select", ["-p"], {
      encoding: "utf8",
    }).trim();
    const ictool = path.join(
      developerDir,
      "..",
      "Applications",
      "Icon Composer.app",
      "Contents",
      "Executables",
      "ictool"
    );
    return fs.existsSync(ictool) ? ictool : null;
  } catch {
    return null;
  }
}

/**
 * Renders a picture of the icon as the home screen shows it, mask and glass
 * included, for `getAppIconImage`. UIKit can't load app icons as images.
 */
async function writePreviewSet(
  ictool: string,
  tmpDir: string,
  catalogDir: string,
  preview: { setName: string; light: string; dark?: string }
) {
  const setDir = path.join(catalogDir, `${preview.setName}.imageset`);
  await fs.promises.mkdir(setDir, { recursive: true });

  const variants = [{ file: "light.png", src: preview.light, dark: false }];
  if (preview.dark) {
    variants.push({ file: "dark.png", src: preview.dark, dark: true });
  }

  for (const variant of variants) {
    // A PNG still gets masked like the home screen does it.
    const document = isIconComposerFile(variant.src)
      ? variant.src
      : await wrapPng(
          tmpDir,
          `${preview.setName}-${variant.file}`,
          variant.src
        );
    // A dark PNG is already dark, so it's rendered as is.
    const rendition =
      variant.dark && isIconComposerFile(variant.src) ? "Dark" : "Default";
    await runIctool(
      ictool,
      document,
      rendition,
      path.join(setDir, variant.file)
    );
  }

  await writeContents(setDir, {
    images: variants.map((variant) => ({
      ...(variant.dark && {
        appearances: [{ appearance: "luminosity", value: "dark" }],
      }),
      filename: variant.file,
      idiom: "universal",
      scale: `${PREVIEW_SCALE}x`,
    })),
    properties: { "compression-type": "lossy" },
  });
}

async function wrapPng(tmpDir: string, name: string, png: string) {
  const document = path.join(tmpDir, `${name}.icon`);
  await fs.promises.mkdir(path.join(document, "Assets"), { recursive: true });
  await fs.promises.copyFile(png, path.join(document, "Assets", "image.png"));
  await fs.promises.writeFile(
    path.join(document, "icon.json"),
    JSON.stringify({
      groups: [{ layers: [{ glass: false, "image-name": "image.png" }] }],
      "supported-platforms": { squares: "shared" },
    })
  );
  return document;
}

async function runIctool(
  ictool: string,
  document: string,
  rendition: string,
  output: string
) {
  const size = String(PREVIEW_POINTS);
  try {
    await promisify(execFile)(ictool, [
      document,
      "--export-image",
      "--output-file",
      output,
      "--platform",
      "iOS",
      "--rendition",
      rendition,
      "--width",
      size,
      "--height",
      size,
      "--scale",
      String(PREVIEW_SCALE),
    ]);
  } catch (error) {
    throw new Error(
      `[expo-dynamic-app-icon] ictool couldn't render "${document}": ${
        (error as Error).message
      }`
    );
  }
  if (!fs.existsSync(output)) {
    throw new Error(
      `[expo-dynamic-app-icon] ictool didn't render "${document}".`
    );
  }
}

type PBXObjects = Record<string, Record<string, any>>;

function findChildGroupId(
  objects: PBXObjects,
  parentId: string,
  name: string
): string | undefined {
  const parent = objects.PBXGroup?.[parentId];
  return parent?.children?.find(
    (child: { value: string; comment?: string }) =>
      child.comment === name && objects.PBXGroup?.[child.value]
  )?.value;
}

/**
 * Removes files in our group that aren't in `keep` (including v1's loose
 * PNGs), with their build files. Removes the group too if nothing's kept.
 */
function pruneIconGroup(
  project: XcodeProject,
  projectName: string,
  keep: Set<string>
) {
  const objects: PBXObjects = project.hash.project.objects;
  objects.PBXGroup ??= {};
  objects.PBXBuildFile ??= {};
  const { firstProject } = project.getFirstProject();
  const projectGroupId = findChildGroupId(
    objects,
    firstProject.mainGroup,
    projectName
  );
  if (!projectGroupId) return;
  const groupId = findChildGroupId(objects, projectGroupId, GROUP_NAME);
  if (!groupId) return;

  const group = objects.PBXGroup[groupId];
  const stale = group.children.filter(
    (child: { comment: string }) => !keep.has(child.comment)
  );
  const fileRefIds = new Set<string>(
    stale.map((child: { value: string }) => child.value)
  );
  const buildFileIds = new Set<string>();
  for (const [id, buildFile] of Object.entries(objects.PBXBuildFile)) {
    if (typeof buildFile === "object" && fileRefIds.has(buildFile.fileRef)) {
      buildFileIds.add(id);
    }
  }

  for (const phase of Object.values(objects.PBXResourcesBuildPhase ?? {})) {
    if (typeof phase === "object" && Array.isArray(phase.files)) {
      phase.files = phase.files.filter(
        (file: { value: string }) => !buildFileIds.has(file.value)
      );
    }
  }
  for (const id of buildFileIds) {
    delete objects.PBXBuildFile[id];
    delete objects.PBXBuildFile[`${id}_comment`];
  }
  for (const id of fileRefIds) {
    delete objects.PBXFileReference?.[id];
    delete objects.PBXFileReference?.[`${id}_comment`];
  }
  group.children = group.children.filter(
    (child: { value: string }) => !fileRefIds.has(child.value)
  );

  if (group.children.length === 0) {
    const projectGroup = objects.PBXGroup[projectGroupId];
    projectGroup.children = projectGroup.children.filter(
      (child: { value: string }) => child.value !== groupId
    );
    delete objects.PBXGroup[groupId];
    delete objects.PBXGroup[`${groupId}_comment`];
  }
}

export function setIconProject(
  project: XcodeProject,
  projectName: string,
  icons: ResolvedIcon[]
): XcodeProject {
  const groupPath = `${projectName}/${GROUP_NAME}`;
  const files = getProjectFiles(icons);
  pruneIconGroup(project, projectName, new Set(files));

  if (files.length > 0) {
    IOSConfig.XcodeUtils.ensureGroupRecursively(project, groupPath);
    for (const file of files) {
      IOSConfig.XcodeUtils.addResourceFileToGroup({
        filepath: `${groupPath}/${file}`,
        groupName: groupPath,
        project,
        isBuildFile: true,
      });
    }
    // The xcode package doesn't know Icon Composer files.
    const objects: PBXObjects = project.hash.project.objects;
    for (const fileRef of Object.values(objects.PBXFileReference ?? {})) {
      if (
        typeof fileRef === "object" &&
        typeof fileRef.path === "string" &&
        fileRef.path.startsWith(`"${groupPath}/`) &&
        fileRef.path.endsWith(`.icon"`)
      ) {
        fileRef.lastKnownFileType = "folder.iconcomposer.icon";
      }
    }
  }

  const [, target] = IOSConfig.Target.findNativeTargetByName(
    project,
    projectName
  );
  const configurations = IOSConfig.XcodeUtils.getBuildConfigurationsForListId(
    project,
    target.buildConfigurationList
  );
  const names = getIosIcons(icons).map((icon) => icon.name);
  for (const [, configuration] of configurations) {
    const primary = String(
      configuration.buildSettings.ASSETCATALOG_COMPILER_APPICON_NAME ?? ""
    ).replace(/^"|"$/g, "");
    const clash = names.find(
      (name) => name.toLowerCase() === primary.toLowerCase()
    );
    if (clash) {
      throw new Error(
        `[expo-dynamic-app-icon] The icon "${clash}" has the same name as the primary iOS icon. Rename it.`
      );
    }
    if (names.length > 0) {
      configuration.buildSettings[ALTERNATE_ICONS_SETTING] = `"${names.join(
        " "
      )}"`;
    } else {
      delete configuration.buildSettings[ALTERNATE_ICONS_SETTING];
    }
  }

  return project;
}

/**
 * v1 wrote alternate icons into Info.plist by hand, along with a primary icon
 * entry that shadowed the one actool generates. actool fills in both now.
 * Entries are matched on v1's exact shape, so hand-written ones survive.
 */
export function removeV1InfoPlistIcons(infoPlist: InfoPlist): InfoPlist {
  for (const key of ["CFBundleIcons", "CFBundleIcons~ipad"]) {
    const icons = infoPlist[key];
    if (typeof icons !== "object" || icons === null || Array.isArray(icons)) {
      continue;
    }
    const dict = icons as Record<string, any>;
    const alternates = dict.CFBundleAlternateIcons;
    if (alternates && typeof alternates === "object") {
      for (const [name, entry] of Object.entries<any>(alternates)) {
        if (isV1AlternateIcon(entry)) {
          delete alternates[name];
        }
      }
      if (Object.keys(alternates).length === 0) {
        delete dict.CFBundleAlternateIcons;
      }
    }
    const primary = dict.CFBundlePrimaryIcon;
    if (
      primary &&
      Object.keys(primary).length === 1 &&
      Array.isArray(primary.CFBundleIconFiles) &&
      primary.CFBundleIconFiles.length === 1 &&
      primary.CFBundleIconFiles[0] === "AppIcon"
    ) {
      delete dict.CFBundlePrimaryIcon;
    }
    if (Object.keys(dict).length === 0) {
      delete infoPlist[key];
    }
  }
  return infoPlist;
}

function isV1AlternateIcon(entry: any) {
  return (
    !!entry &&
    typeof entry === "object" &&
    Object.keys(entry).sort().join() ===
      "CFBundleIconFiles,UIPrerenderedIcon" &&
    Array.isArray(entry.CFBundleIconFiles) &&
    entry.CFBundleIconFiles.length === 1 &&
    typeof entry.UIPrerenderedIcon === "boolean"
  );
}

export const withIosDynamicAppIcons: ConfigPlugin<ResolvedIcon[]> = (
  config,
  icons
) => {
  config = withDangerousMod(config, [
    "ios",
    async (config) => {
      await writeIosAssets(
        config.modRequest.projectRoot,
        path.join(
          config.modRequest.platformProjectRoot,
          config.modRequest.projectName!
        ),
        icons,
        config.ios?.icon ?? config.icon
      );
      return config;
    },
  ]);

  config = withXcodeProject(config, (config) => {
    config.modResults = setIconProject(
      config.modResults,
      config.modRequest.projectName!,
      icons
    );
    return config;
  });

  config = withInfoPlist(config, (config) => {
    config.modResults = removeV1InfoPlistIcons(config.modResults);
    return config;
  });

  return config;
};
