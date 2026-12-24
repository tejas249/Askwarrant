import { ImageResponse } from "next/og";

export const alt = "Askwarrant: AI answers from your company documents, limited to what each person may read";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", padding: 48, background: "#dfdad1" }}>
      <div style={{ position: "relative", width: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 60, background: "#f5f2ed", color: "#2b2a28", border: "3px solid #2b2a28", borderRadius: 24 }}>
        {/* The folded corner: page background over the cut, then the fold. */}
        <svg width="150" height="150" viewBox="0 0 150 150" style={{ position: "absolute", top: -3, right: -3 }}>
          <path d="M0 0h150v150Z" fill="#dfdad1" /><path d="M1.5 1.5V126a22 22 0 0 0 22 22h125Z" fill="#3b87f5" stroke="#2b2a28" strokeWidth="3" strokeLinejoin="round" />
        </svg>
        <div style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 40, fontWeight: 600 }}>
          <svg width="64" height="64" viewBox="0 0 32 32" fill="none">
            <rect x="1" y="1" width="30" height="30" rx="8" fill="#111" />
            <path d="M9 10.5A2.5 2.5 0 0 1 11.5 8h9A2.5 2.5 0 0 1 23 10.5v7a2.5 2.5 0 0 1-2.5 2.5H15l-4.2 3.3c-.5.4-1.3 0-1.3-.6V20.4A2.5 2.5 0 0 1 9 18.5v-8Z" fill="#fff" />
            <path d="m12.6 14.2 2.3 2.3 4.6-4.6" stroke="#111" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Askwarrant
        </div>
        <div style={{ display: "flex", flexDirection: "column", fontSize: 70, lineHeight: 1.1, letterSpacing: -3, fontWeight: 600 }}>
          <span>Ask your company documents.</span><span style={{ color: "#1763cf" }}>Get answers you can check.</span>
        </div>
        <div style={{ display: "flex", fontSize: 30, color: "#45433f" }}>Every answer cites its source and only uses what you may read.</div>
      </div>
    </div>, size);
}
