import type { Metadata } from "next";
import { DeviceView } from "../device-view";

export const metadata: Metadata = { title: "Devices" };

export default function DevicesPage() {
  return <DeviceView />;
}
