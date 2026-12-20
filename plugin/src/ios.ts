import { generateImageAsync } from "@expo/image-utils";
import {
  ConfigPlugin,
  InfoPlist,
  IOSConfig,
  XcodeProject,
  withDangerousMod,
  withInfoPlist,
  withXcodeProject,
} from "expo/config-plugins";
import fs from "fs";
import path from "path";

import type { ResolvedIcon } from "./props";

const GROUP_NAME = "DynamicAppIcons";
const ASSET_CATALOG = "DynamicAppIcons.xcassets";
const ALTERNATE_ICONS_SETTING = "ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES";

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
 * which is the name passed to setAlternateIconName.
 */
export function getProjectFiles(icons: ResolvedIcon[]) {
  const iosIcons = getIosIcons(icons);
  const files = iosIcons
    .filter((icon) => isIconComposerFile(icon.ios))
    .map((icon) => `${icon.name}.icon`);
  if (iosIcons.some((icon) => !isIconComposerFile(icon.ios))) {
    files.push(ASSET_CATALOG);
  }
  return files;
}

export async function writeIosAssets(
  projectRoot: string,
  iosProjectDir: string,
  icons: ResolvedIcon[]
) {
  const outputDir = path.join(iosProjectDir, GROUP_NAME);
  await fs.promises.rm(outputDir, { recursive: true, force: true });

  const iosIcons = getIosIcons(icons);
  if (iosIcons.length === 0) {
    return;
  }
  await fs.promises.mkdir(outputDir, { recursive: true });

  for (const icon of iosIcons) {
    const src = path.resolve(projectRoot, icon.ios);

    if (isIconComposerFile(icon.ios)) {
      if (!fs.existsSync(path.join(src, "icon.json"))) {
        throw new Error(
          `[expo-dynamic-app-icon] Icon "${icon.name}": "${icon.ios}" is not an Icon Composer file (no icon.json inside).`
        );
      }
      await fs.promises.cp(src, path.join(outputDir, `${icon.name}.icon`), {
        recursive: true,
      });
      continue;
    }

    const catalogDir = path.join(outputDir, ASSET_CATALOG);
    const iconSetDir = path.join(catalogDir, `${icon.name}.appiconset`);
    await fs.promises.mkdir(iconSetDir, { recursive: true });
    await fs.promises.writeFile(
      path.join(catalogDir, "Contents.json"),
      JSON.stringify({ info: { author: "expo", version: 1 } }, null, 2)
    );

    // The App Store rejects app icons with an alpha channel.
    const { source } = await generateImageAsync(
      { projectRoot, cacheType: "expo-dynamic-app-icon-ios" },
      {
        src,
        name: "icon_1024.png",
        width: 1024,
        height: 1024,
        resizeMode: "cover",
        removeTransparency: true,
        backgroundColor: "#ffffff",
      }
    );
    await fs.promises.writeFile(path.join(iconSetDir, "icon.png"), source);
    await fs.promises.writeFile(
      path.join(iconSetDir, "Contents.json"),
      JSON.stringify(
        {
          images: [
            {
              filename: "icon.png",
              idiom: "universal",
              platform: "ios",
              size: "1024x1024",
            },
          ],
          info: { author: "expo", version: 1 },
        },
        null,
        2
      )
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
        icons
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
