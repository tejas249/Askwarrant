import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", background: "#111" }}>
      <svg width="180" height="180" viewBox="0 0 32 32" fill="none">
        <path d="M9 10.5A2.5 2.5 0 0 1 11.5 8h9A2.5 2.5 0 0 1 23 10.5v7a2.5 2.5 0 0 1-2.5 2.5H15l-4.2 3.3c-.5.4-1.3 0-1.3-.6V20.4A2.5 2.5 0 0 1 9 18.5v-8Z" fill="#fff" />
        <path d="m12.6 14.2 2.3 2.3 4.6-4.6" stroke="#111" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>, size);
}
