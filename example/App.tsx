import {
  getAppIcon,
  IconName,
  resetAppIcon,
  setAppIcon,
} from "@bsky.app/expo-dynamic-app-icon";
import { useEffect, useState } from "react";
import { Button, Linking, Text, View } from "react-native";

declare module "@bsky.app/expo-dynamic-app-icon" {
  interface Register {
    iconName: "light" | "dark";
  }
}

export default function App() {
  const [icon, setIcon] = useState<IconName | null>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    getAppIcon().then(setIcon, (e) => setError(String(e)));
  }, []);

  // For testing from the command line, e.g. dynamicappiconexample://set/dark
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
      await (name ? setAppIcon(name) : resetAppIcon());
      setIcon(await getAppIcon());
    } catch (e) {
      setError(`${(e as { code?: string }).code}: ${(e as Error).message}`);
    }
  }

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: "white",
        alignItems: "center",
        justifyContent: "center",
        gap: 16,
      }}
    >
      <Text testID="current-icon">
        Current icon: {icon === undefined ? "…" : icon ?? "default"}
      </Text>
      {error && <Text style={{ color: "red" }}>{error}</Text>}
      <Button title="Default" onPress={() => change(null)} />
      <Button title="Light (PNG)" onPress={() => change("light")} />
      <Button title="Dark (.icon / adaptive)" onPress={() => change("dark")} />
    </View>
  );
}
