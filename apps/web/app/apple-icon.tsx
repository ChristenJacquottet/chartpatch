import { ImageResponse } from "next/og";
import { appIcon } from "@/lib/brand/svg";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** Home-screen icon. The phone rounds the corners itself, so the tile is square. */
export default function AppleIcon() {
  const src = `data:image/svg+xml;base64,${Buffer.from(appIcon(0)).toString("base64")}`;
  return new ImageResponse(<img src={src} alt="" width={180} height={180} />, size);
}
