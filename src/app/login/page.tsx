import type { Metadata } from "next";
import Link from "next/link";
import { LoginForm } from "@/components/LoginForm";
import { Logo } from "@/components/Logo";
import { AccessDemo } from "@/components/landing/Motion";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <div className="auth">
      <aside className="auth-side">
        <Link href="/"><Logo /></Link>
        <div style={{ display: "grid", placeItems: "center" }}><AccessDemo /></div>
        <div>
          <h2>Same question, different people, different answers.</h2>
          <p>Every answer is limited to the documents the person asking is allowed to read.</p>
        </div>
      </aside>
      <main className="auth-main">
        <div className="auth-box">
          <h1>Sign in</h1>
          <p className="sub" style={{ margin: 0 }}>Use one of the demo accounts below to explore.</p>
          <LoginForm />
        </div>
      </main>
    </div>
  );
}
