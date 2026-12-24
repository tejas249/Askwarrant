import Link from "next/link";
import { Logo } from "@/components/Logo";
import { GUIDES } from "@/content/guides";

const SHORT: Record<string, string> = {
  "permission-aware-rag": "Permission-aware RAG", "ai-for-hr-policy-questions": "AI for HR questions",
  "ai-runbook-search": "AI runbook search", "glean-alternative-for-small-teams": "Glean alternative",
};

export function SiteFooter() {
  return (
    <footer className="footer">
      <div className="container">
        <div><Logo /><p>Cited, permission-aware answers from your company&apos;s documents.</p></div>
        <div><h4>Product</h4><ul><li><Link href="/try">Try it</Link></li><li><Link href="/#features">Features</Link></li><li><Link href="/#faq">FAQ</Link></li><li><Link href="/signup">Create an account</Link></li><li><Link href="/login">Sign in</Link></li></ul></div>
        <div><h4>Guides</h4><ul>{GUIDES.map((g) => <li key={g.slug}><Link href={`/guides/${g.slug}`}>{SHORT[g.slug] ?? g.heading}</Link></li>)}</ul></div>
        <div><h4>Trust</h4><ul><li><Link href="/privacy">Where your data goes</Link></li><li><a href="https://github.com/tejas249/Askwarrant">Source code</a></li></ul></div>
        <div className="legal"><span>© {new Date().getFullYear()} Askwarrant</span></div>
      </div>
    </footer>
  );
}
