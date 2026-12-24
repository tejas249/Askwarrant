import Link from "next/link";
import { Logo } from "@/components/Logo";
import { AccessDemo } from "@/components/landing/Motion";

/** The frame for account pages: a single column, or two with the product shown alongside. */
export function AuthShell({ children, showcase = false }: { children: React.ReactNode; showcase?: boolean }) {
  return (
    <div className={showcase ? "auth" : "auth auth-single"}>
      {showcase && (
        <aside className="auth-side">
          <Link href="/" aria-label="Askwarrant home"><Logo /></Link>
          <div style={{ display: "grid", placeItems: "center" }}><AccessDemo /></div>
          <div>
            <h2>Same question, different people, different answers.</h2>
            <p>Every answer is limited to the documents the person asking is allowed to read.</p>
          </div>
        </aside>
      )}
      <main className="auth-main"><div className="auth-box">
        <Link href="/" aria-label="Askwarrant home" className={showcase ? "auth-logo auth-logo-mobile" : "auth-logo"}><Logo /></Link>{children}
      </div></main>
    </div>
  );
}
