import type { Metadata } from "next";
import { AuthShell } from "@/components/AuthShell";
import { Oops } from "@/components/Oops";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return <AuthShell><Oops title="Page not found" text="This address doesn't lead anywhere. The link may be old or mistyped." href="/" label="Go to the home page" /></AuthShell>;
}
