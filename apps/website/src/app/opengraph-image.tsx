import { ImageResponse } from "next/og"

export const alt = "easyshell — Interactive Linux, Shell & DevOps Practice"
export const size = {
  width: 1200,
  height: 630,
}
export const contentType = "image/png"

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        height: "100%",
        width: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: "#0a0a0a",
        backgroundImage:
          "radial-gradient(circle at 80% 20%, rgba(16, 185, 129, 0.22), transparent 50%), radial-gradient(circle at 15% 85%, rgba(34, 197, 94, 0.14), transparent 45%)",
        padding: "56px 64px",
        color: "#fafafa",
        fontFamily: "sans-serif",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", fontSize: 40, fontWeight: 800 }}>
          <span>easy</span>
          <span style={{ color: "#22c55e" }}>shell</span>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            border: "1px solid rgba(34, 197, 94, 0.35)",
            backgroundColor: "rgba(34, 197, 94, 0.1)",
            borderRadius: 999,
            padding: "8px 18px",
            fontSize: 20,
            color: "#86efac",
          }}
        >
          <span>easyshell.sh</span>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            fontSize: 64,
            fontWeight: 800,
            lineHeight: 1.08,
            letterSpacing: "-0.02em",
          }}
        >
          <span>Interactive Linux, Shell</span>
          <span style={{ color: "#4ade80" }}>&amp; DevOps Practice</span>
        </div>
        <div
          style={{
            fontSize: 28,
            color: "#a3a3a3",
            lineHeight: 1.4,
            maxWidth: 920,
          }}
        >
          Hands-on browser sandbox terminals with real container grading across
          89+ challenges and 9 structured tracks.
        </div>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          border: "1px solid #262626",
          backgroundColor: "#141414",
          borderRadius: 16,
          padding: "20px 26px",
          fontFamily: "monospace",
          fontSize: 22,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ color: "#22c55e" }}>$</span>
          <span style={{ color: "#e5e5e5" }}>
            grep &apos; 500 &apos; access.log | awk &apos;&#123;print
            $7&#125;&apos; | sort | uniq -c
          </span>
        </div>
        <div
          style={{
            display: "flex",
            color: "#4ade80",
            fontSize: 20,
            fontWeight: 700,
          }}
        >
          4/4 PASS
        </div>
      </div>
    </div>,
    {
      ...size,
    },
  )
}
