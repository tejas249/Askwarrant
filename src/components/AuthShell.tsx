import Link from "next/link";
import { Logo } from "@/components/Logo";

/** The single-column frame for account pages. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth auth-single">
      <main className="auth-main"><div className="auth-box"><Link href="/" className="auth-logo"><Logo /></Link>{children}</div></main>
    </div>
  );
}
