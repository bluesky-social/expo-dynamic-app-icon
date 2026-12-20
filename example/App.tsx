import {
  AppIcon,
  getAppIcon,
  IconName,
  resetAppIconAsync,
  setAppIconAsync,
} from "@bsky.app/expo-dynamic-app-icon";
import { useEffect, useState } from "react";
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";

declare module "@bsky.app/expo-dynamic-app-icon" {
  interface Register {
    iconName: "midnight" | "sunset" | "forest" | "grape" | "mono";
  }
}

const ICONS: { name: IconName | null; label: string }[] = [
  { name: null, label: "Default" },
  { name: "midnight", label: "Midnight" },
  { name: "sunset", label: "Sunset" },
  { name: "forest", label: "Forest" },
  { name: "grape", label: "Grape" },
  // A PNG on iOS, to cover that path too.
  { name: "mono", label: "Mono" },
];

const BLUE = "#006AFF";

const light = {
  background: "#FFFFFF",
  card: "#F1F3F5",
  pressed: "#E2E7EE",
  border: "#D4DBE2",
  text: "#0B0F14",
  secondary: "#6F869F",
};
const dark: typeof light = {
  background: "#000000",
  card: "#161E27",
  pressed: "#1E2936",
  border: "#2E4052",
  text: "#FFFFFF",
  secondary: "#8C9EB2",
};

export default function App() {
  const colors = useColorScheme() === "dark" ? dark : light;
  const [icon, setIcon] = useState(getAppIcon);
  const [error, setError] = useState<string>();

  // For testing from the command line, e.g. dynamicappiconexample://set/sunset
  useEffect(() => {
    const onUrl = (url?: string | null) => {
      const name = url?.match(/:\/\/set\/(\w+)/)?.[1];
      if (name) change(name === "default" ? null : (name as IconName));
    };
    Linking.getInitialURL().then(onUrl);
    const subscription = Linking.addEventListener("url", (e) => onUrl(e.url));
    return () => subscription.remove();
  }, []);

  async function change(name: IconName | null) {
    setError(undefined);
    try {
      await (name ? setAppIconAsync(name) : resetAppIconAsync());
      setIcon(getAppIcon());
    } catch (e) {
      setError(`${(e as { code?: string }).code}: ${(e as Error).message}`);
    }
  }

  const current = ICONS.find((i) => i.name === icon) ?? ICONS[0];

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.title, { color: colors.text }]}>App Icon</Text>

      <View style={styles.hero}>
        <AppIcon name={current.name} size={96} />
        <Text
          testID="current-icon"
          style={[styles.heroLabel, { color: colors.text }]}
        >
          {current.label}
        </Text>
      </View>

      {error && <Text style={styles.error}>{error}</Text>}

      <Text style={[styles.sectionLabel, { color: colors.secondary }]}>
        Default icons
      </Text>
      <View
        accessibilityRole="radiogroup"
        style={[styles.group, { backgroundColor: colors.card }]}
      >
        {ICONS.map((item, i) => {
          const selected = item.name === icon;
          return (
            <Pressable
              key={item.label}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={`Set app icon to ${item.label}`}
              onPress={() => change(item.name)}
              style={({ pressed }) => [
                styles.row,
                pressed && { backgroundColor: colors.pressed },
                i < ICONS.length - 1 && {
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderColor: colors.border,
                },
              ]}
            >
              <AppIcon name={item.name} size={40} />
              <Text style={[styles.rowLabel, { color: colors.text }]}>
                {item.label}
              </Text>
              <View
                style={[
                  styles.radio,
                  { borderColor: selected ? BLUE : colors.border },
                ]}
              >
                {selected && <View style={styles.radioDot} />}
              </View>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingTop: 72,
    paddingBottom: 48,
  },
  title: {
    fontSize: 28,
    fontWeight: "800",
  },
  hero: {
    alignItems: "center",
    gap: 12,
    marginTop: 32,
    marginBottom: 36,
  },
  heroLabel: {
    fontSize: 17,
    fontWeight: "600",
  },
  error: {
    color: "#EC4868",
    marginBottom: 16,
  },
  sectionLabel: {
    fontSize: 15,
    fontWeight: "600",
    marginBottom: 8,
  },
  group: {
    borderRadius: 12,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
  },
  rowLabel: {
    flex: 1,
    fontSize: 16,
    fontWeight: "600",
  },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  radioDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: BLUE,
  },
});
