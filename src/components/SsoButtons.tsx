import { GoogleLogo, MicrosoftLogo } from "@/components/BrandLogos";
import type { ProviderId } from "@/lib/oauth";

/** Google / Microsoft buttons, then a divider when an email form follows. */
export function SsoButtons({ providers, next = "/ask", divider }: { providers: ProviderId[]; next?: string; divider?: string }) {
  if (!providers.length) return null;
  const href = (p: ProviderId) => `/api/auth/oauth/${p}${next !== "/ask" ? `?next=${encodeURIComponent(next)}` : ""}`;
  return (
    <div className="sso">
      {providers.includes("google") && <a className="btn sso-btn" href={href("google")}><GoogleLogo /> Continue with Google</a>}
      {providers.includes("microsoft") && <a className="btn sso-btn" href={href("microsoft")}><MicrosoftLogo /> Continue with Microsoft</a>}
      {divider && <div className="sso-or"><span>{divider}</span></div>}
    </div>
  );
}
