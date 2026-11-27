"use client";

import { useTheme } from "./theme";

export function DeviceArt() {
  const theme = useTheme();
  return (
    <img src={theme === "light" ? "/images/swarm-devices-light.webp" : "/images/swarm-devices.webp"}
      alt="A laptop, desktop, and phone together in a studio"
      width={1200} height={800} loading="lazy" decoding="async" data-art-theme={theme} />
  );
}
