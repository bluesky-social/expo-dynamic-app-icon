import { resolveIcons } from "../props";

describe(resolveIcons, () => {
  it("returns no icons for empty props", () => {
    expect(resolveIcons(undefined)).toEqual([]);
    expect(resolveIcons({})).toEqual([]);
  });

  it("keeps per-platform images", () => {
    expect(
      resolveIcons({
        dark: { ios: "./dark.icon", android: "./dark.png" },
        classic: { ios: "./classic.png" },
        mono: {
          android: {
            foregroundImage: "./fg.png",
            backgroundColor: "#000000",
            monochromeImage: "./mono.png",
          },
        },
      })
    ).toEqual([
      { name: "dark", ios: "./dark.icon", android: "./dark.png" },
      { name: "classic", ios: "./classic.png" },
      {
        name: "mono",
        android: {
          foregroundImage: "./fg.png",
          backgroundColor: "#000000",
          monochromeImage: "./mono.png",
        },
      },
    ]);
  });

  it("rejects the removed array form", () => {
    expect(() => resolveIcons(["./a.png"])).toThrow(/removed in 2.0/);
  });

  it("rejects prerendered with a migration hint", () => {
    expect(() =>
      resolveIcons({ dark: { ios: "./dark.png", prerendered: true } })
    ).toThrow(/prerendered.*removed in 2.0/);
  });

  it.each(["1dark", "dark-mode", "dark mode", "_dark", "NaN", "inf"])(
    "rejects the name %p",
    (name) => {
      expect(() => resolveIcons({ [name]: { ios: "./a.png" } })).toThrow(
        /Invalid icon name/
      );
    }
  );

  it("rejects names that differ only by case", () => {
    expect(() =>
      resolveIcons({ Dark: { ios: "./a.png" }, dark: { ios: "./b.png" } })
    ).toThrow(/differ only by case/);
  });

  it("rejects names whose Android resources would collide", () => {
    expect(() =>
      resolveIcons({
        dark: { android: "./a.png" },
        Dark_Round: { android: "./b.png" },
      })
    ).toThrow(/overwrite each other/);
  });

  it("requires at least one platform", () => {
    expect(() => resolveIcons({ dark: {} })).toThrow(
      /needs an "ios" or "android"/
    );
  });

  it("rejects unknown options", () => {
    expect(() => resolveIcons({ dark: { ios: "./a.png", web: "x" } })).toThrow(
      /unknown option "web"/
    );
    expect(() =>
      resolveIcons({
        dark: { android: { foregroundImage: "./a.png", tint: 1 } },
      })
    ).toThrow(/unknown adaptive icon option "tint"/);
  });

  it("requires PNGs unless iOS gets an Icon Composer file", () => {
    expect(() => resolveIcons({ dark: { ios: "./dark.jpg" } })).toThrow(
      /must be a .png file/
    );
    expect(() => resolveIcons({ dark: { android: "./dark.webp" } })).toThrow(
      /must be a .png file/
    );
  });

  it("requires a foreground image and a hex background color", () => {
    expect(() =>
      resolveIcons({ dark: { android: { backgroundColor: "#000000" } } })
    ).toThrow(/foregroundImage/);
    expect(() =>
      resolveIcons({
        dark: {
          android: { foregroundImage: "./a.png", backgroundColor: "red" },
        },
      })
    ).toThrow(/hex color/);
  });
});
