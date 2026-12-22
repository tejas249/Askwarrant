"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, FolderOpen, MessageCircle, Users } from "@/components/icons";

export function NavLinks({ admin }: { admin: boolean }) {
  const path = usePathname();
  const items = [
    { href: "/ask", label: "Ask", Icon: MessageCircle },
    { href: "/documents", label: "Documents", Icon: FolderOpen },
    ...(admin ? [{ href: "/team", label: "Team", Icon: Users }, { href: "/admin", label: "Admin", Icon: BarChart3 }] : []),
  ];
  return (
    <nav className="links">
      {items.map(({ href, label, Icon }) => (
        <Link key={href} href={href} className={path.startsWith(href) || (href === "/documents" && path.startsWith("/sources")) ? "active" : ""}>
          <Icon size={15} /><span>{label}</span>
        </Link>
      ))}
    </nav>
  );
}
