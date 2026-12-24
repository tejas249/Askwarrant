import Link from "next/link";
import { ArrowRight, Check, Plus } from "@/components/icons";
import { currentUser } from "@/lib/session";
import { SiteFooter } from "@/components/SiteFooter";
import { enabledProviders } from "@/lib/oauth";
import { jsonLd, pageMeta, SITE_NAME, SITE_URL } from "@/lib/site";
import { AccessDemo, EvalDemo, HeroDemo, LandingNav, RefuseDemo, Reveal } from "@/components/landing/Motion";
import { HeroFlow, Rotator, TwoAnswers } from "@/components/landing/HeroArt";
import { Node, Rails, Sheet } from "@/components/landing/Paper";
import { BentoGrid } from "@/components/landing/Bento";

export const dynamic = "force-dynamic";

const DESCRIPTION = "Ask questions about your company's documents and get answers with sources. Each person only gets answers from files they're allowed to read.";
export const metadata = pageMeta({ title: "Askwarrant: AI answers from company documents, with sources", description: DESCRIPTION, path: "/" });

const FAQ = [
  ["Can admins read every document?", "No. Admins see usage and cost, not documents or questions. They can turn on question review, and everyone is told when they do. An admin who adds themselves to a group can read what's shared with it, and the document's owner sees that in its access log."],
  ["Which models does it use?", "Anthropic by default, with optional free-tier providers (Groq, Gemini, OpenRouter, Cerebras or a local Ollama model) in a fallback chain. An offline answerer runs when no keys are set."],
  ["What happens when the answer isn't in my documents?", "It says so. A support gate checks the retrieved passages cover the question before the model is called, and a verifier flags any uncited claim."],
  ["Where is my data stored?", "In your own Postgres with pgvector, or an embedded Postgres for local use. To write an answer, your question and the passages it needs go to the AI service your workspace allows, or to none at all."],
];

export default async function Landing() {
  const user = await currentUser();
  const sso = enabledProviders();
  const start = user ? "/ask" : "/try";
  const startLabel = user ? "Open Askwarrant" : "Try it now";

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd({
        "@context": "https://schema.org",
        "@graph": [
          { "@type": "WebSite", name: SITE_NAME, url: SITE_URL },
          { "@type": "SoftwareApplication", name: SITE_NAME, url: SITE_URL, description: DESCRIPTION, applicationCategory: "BusinessApplication", operatingSystem: "Web",
            featureList: ["Answers with links to their sources", "Per-document access rules", "Says when documents don't cover a question", "Choice of AI provider"] },
        ],
      })} />
      <LandingNav signedIn={!!user} />

      <section className="hero band grain" id="product">
        <div className="container">
          <Sheet>
            <div className="hero-grid">
              <div className="hero-text">
                <h1><span className="nowrap">Ask your <Rotator words={["handbook", "runbook", "policies", "contracts", "wiki"]} /></span><br />and get answers you can check.</h1>
                <p className="lede">Askwarrant answers from the files each person is allowed to read, cites every claim, and says &ldquo;I don&apos;t know&rdquo; instead of guessing.</p>
                <div className="actions">
                  <Link href={start} className="btn primary lg">{startLabel} <ArrowRight size={15} /></Link>
                  <a href="#features" className="btn ghost lg">How it works</a>
                </div>
                {!user && <p className="hero-note"><Check size={13} /> No account needed to try it {sso.length > 0 && <><Check size={13} /> Sign in with {sso.map((p) => (p === "google" ? "Google" : "Microsoft")).join(" or ")}</>}</p>}
              </div>
              <div className="hero-art-wrap"><HeroFlow /></div>
            </div>
          </Sheet>
        </div>
      </section>

      <section className="band">
        <Rails />
        <div className="container">
          <div className="section-intro mid">
            <h2>Built for answers you can defend.</h2>
            <p>Most document chatbots guess. Askwarrant shows its work and respects your access rules.</p>
          </div>
          <Reveal><HeroDemo /></Reveal>
        </div>
      </section>

      <section className="band grain" id="features">
        <div className="container">
          <div className="section-intro"><span className="eyebrow">How it works</span><h2>Three rules every answer follows</h2></div>
          <div className="splits">
            <div className="split">
              <div className="split-text">
                <h3>Only what you&apos;re allowed to read.</h3>
                <p>Access rules are applied inside the search query, before anything is ranked. A document you can&apos;t open never reaches the model.</p>
                <ul>
                  <li><Check size={16} /> Share with yourself or specific groups</li>
                  <li><Check size={16} /> Admins get no back-door access</li>
                  <li><Check size={16} /> Changes apply on the next question</li>
                </ul>
              </div>
              <div className="split-show"><AccessDemo /></div>
            </div>
            <div className="split">
              <Node /><Node /><Node />
              <div className="split-text">
                <h3>Says &ldquo;I don&apos;t know&rdquo; when it should.</h3>
                <p>If the passages you can read don&apos;t cover the question, Askwarrant stops before calling the model. No confident-sounding guesses.</p>
                <Link href="/try" className="btn">Try asking something off-limits <ArrowRight size={15} /></Link>
              </div>
              <div className="split-show"><RefuseDemo /></div>
            </div>
            <div className="split">
              <Node /><Node /><Node />
              <div className="split-text">
                <h3>Every change is measured.</h3>
                <p>An 85-question test set runs in CI. A prompt or retrieval change that lowers accuracy, or lets a restricted passage through, fails the build.</p>
                <ul>
                  <li><Check size={16} /> Retrieval, answers, refusals and citations scored</li>
                  <li><Check size={16} /> Regressions over 3 points fail</li>
                </ul>
              </div>
              <div className="split-show"><EvalDemo /></div>
            </div>
          </div>
        </div>
      </section>

      <section className="band" id="platform">
        <Rails />
        <div className="container">
          <div className="section-intro">
            <h2>Everything underneath, done properly.</h2>
            <p>The parts you don&apos;t see are what make the answers trustworthy.</p>
          </div>
          <BentoGrid />
        </div>
      </section>

      <section className="band grain" id="faq">
        <div className="container">
          <div className="section-intro mid"><h2>Questions people ask first</h2></div>
          <div className="faq">
            {FAQ.map(([q, a]) => <details key={q}><summary>{q} <Plus size={18} /></summary><p>{a}</p></details>)}
          </div>
        </div>
      </section>

      <section className="band">
        <Rails />
        <div className="container">
          <div className="cta-win"><div className="cta-win-in">
            <div className="cta-bar" aria-hidden="true">
              <svg width="58" height="12" viewBox="0 0 58 12" fill="none" stroke="var(--ink)" strokeWidth="1.3"><path d="M1 10h10M25 1.5l9 9m0-9-9 9M47.5 1.5h9v9h-9z" /></svg>
            </div>
            <div className="cta-body">
              <div>
                <h2>See it answer differently for different people.</h2>
                <p>Ask as Bob, then as Carol, and compare the answers. You don&apos;t need an account.</p>
                <Link href="/try" className="btn primary lg">Try it now <ArrowRight size={15} /></Link>
              </div>
              <TwoAnswers />
            </div>
          </div></div>
        </div>
      </section>

      <SiteFooter />
    </>
  );
}
