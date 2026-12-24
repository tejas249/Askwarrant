import { LandingNav } from "@/components/landing/Motion";
import { TryIt } from "@/components/TryIt";
import { DEMO_DOCS } from "@/content/demo";
import { demoText } from "@/lib/demo";
import { enabledProviders } from "@/lib/oauth";
import { currentUser } from "@/lib/session";
import { canSignUpByEmail } from "@/lib/signup";
import { pageMeta } from "@/lib/site";

export const dynamic = "force-dynamic";
export const metadata = pageMeta({
  title: "Try Askwarrant without an account", path: "/try",
  description: "Ask questions about a sample company's documents, then switch person and see the answer change with what they're allowed to read. No sign-in needed.",
});

export default async function TryPage() {
  const user = await currentUser();
  const canSignUp = !user && (canSignUpByEmail() || enabledProviders().length > 0);
  return (
    <>
      <LandingNav signedIn={!!user} trying={{ canSignUp }} />
      <main><TryIt docs={DEMO_DOCS.map((d) => ({ title: d.title, group: d.group, text: demoText(d.file) }))} canSignUp={canSignUp} /></main>
    </>
  );
}
