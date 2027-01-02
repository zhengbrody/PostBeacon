import { ImageResponse } from "next/og";
import { AUDIENCE, HEADLINE, SITE_TITLE } from "@/components/landing/copy";

// Generated share card — no static asset to maintain; renders the brand in code.
// Node runtime, consistent with the rest of the app.
export const runtime = "nodejs";
export const alt = SITE_TITLE;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        padding: "80px",
        background: "#07070b",
        color: "#e9e9ee",
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ display: "flex", fontSize: 36, fontWeight: 700, letterSpacing: -1 }}>
        <span>Post</span>
        <span style={{ color: "#a78bfa" }}>Beacon</span>
      </div>
      <div
        style={{
          marginTop: 44,
          fontSize: 70,
          fontWeight: 800,
          lineHeight: 1.05,
          letterSpacing: -2,
          maxWidth: 920,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <span>{HEADLINE[0]}</span>
        <span>{HEADLINE[1]}</span>
      </div>
      <div style={{ marginTop: 34, fontSize: 30, color: "#a1a1aa", maxWidth: 840 }}>
        {`${AUDIENCE}. You post it yourself; nothing is posted automatically.`}
      </div>
    </div>,
    { ...size }
  );
}
