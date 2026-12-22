import Link from "next/link";
import { requireUser } from "@/lib/session";
import { PRIVATE } from "@/lib/site";
import { Logo } from "@/components/Logo";
import { NavLinks } from "@/components/NavLinks";
import { SignOut } from "@/components/SignOut";
import { ScrollState } from "@/components/ScrollState";

export const metadata = PRIVATE;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const initials = user.name.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  return (
    <>
      <ScrollState />
      <header className="appnav"><div className="appnav-in">
        <Link href="/" aria-label="Askwarrant home" className="brand"><Logo size={26} /></Link>
        <NavLinks admin={user.role === "admin"} />
        <div className="who">
          <Link href="/settings" className="me" aria-label={`${user.name}: privacy and data settings`} title="Privacy and data">
            <span className="name">{user.name} <span className="tag" style={{ marginLeft: 4 }}>{user.role}</span></span>
            <span className="avatar" aria-hidden="true">{initials}</span>
          </Link>
          <SignOut />
        </div>
      </div></header>
      <main className="appmain">{children}</main>
    </>
  );
}
