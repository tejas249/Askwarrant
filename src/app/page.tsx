import Link from "next/link";
import { ArrowRight, Check, Plus, ShieldCheck } from "@/components/icons";
import { currentUser } from "@/lib/session";
import { SiteFooter } from "@/components/SiteFooter";
import { enabledProviders } from "@/lib/oauth";
import { jsonLd, pageMeta, SITE_NAME, SITE_URL } from "@/lib/site";
import { AccessDemo, EvalDemo, HeroDemo, LandingNav, RefuseDemo, Reveal } from "@/components/landing/Motion";
import { HeroFlow, Rotator } from "@/components/landing/HeroArt";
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
  const start = user ? "/ask" : "/signup";
  const startLabel = user ? "Open Askwarrant" : "Get started";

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

      <section className="hero" id="product">
        <div className="hero-bg" aria-hidden="true">
          <svg width="100%" height="100%"><defs><pattern id="hero-dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1.1" fill="#d9d9d6" /></pattern></defs><rect width="100%" height="100%" fill="url(#hero-dots)" /></svg>
        </div>
        <div className="container">
          <div className="hero-grid">
            <div className="hero-text">
              <Reveal>
                <span className="hero-pill"><ShieldCheck size={14} /> Permission-aware answers, with sources</span>
              </Reveal>
              <Reveal delay={0.06}>
                <h1><span className="nowrap">Ask your <Rotator words={["handbook", "runbook", "policies", "contracts", "wiki"]} /></span><br /><span className="dim">and get answers you can check.</span></h1>
              </Reveal>
              <Reveal delay={0.12}>
                <p className="lede">Askwarrant answers from the files each person is allowed to read, cites every claim, and says &ldquo;I don&apos;t know&rdquo; instead of guessing.</p>
              </Reveal>
              <Reveal delay={0.18}>
                <div className="actions">
                  <Link href={start} className="btn primary lg">{startLabel} <ArrowRight size={15} /></Link>
                  <a href="#features" className="btn lg">How it works</a>
                </div>
                {!user && <p className="hero-note">{sso.length > 0 && <><Check size={13} /> Sign in with {sso.map((p) => (p === "google" ? "Google" : "Microsoft")).join(" or ")} <Check size={13} /> Your team set up automatically </>}<Check size={13} /> Permission-aware by design</p>}
              </Reveal>
            </div>
            <Reveal className="hero-art-wrap" delay={0.15}><HeroFlow /></Reveal>
          </div>
          <Reveal className="hero-panel" delay={0.1}>
            <div className="panel hero-p"><HeroDemo /></div>
          </Reveal>
        </div>
      </section>

      <section className="section" id="features">
        <div className="container">
          <Reveal className="section-intro">
            <h2>Built for answers you can defend.</h2>
            <p>Most document chatbots guess. Askwarrant shows its work and respects your access rules.</p>
          </Reveal>

          <div className="split">
            <Reveal className="split-text">
              <h3>Only what you&apos;re allowed to read.</h3>
              <p>Access rules are applied inside the search query, before anything is ranked. A document you can&apos;t open never reaches the model.</p>
              <ul>
                <li><Check size={16} /> Share with yourself or specific groups</li>
                <li><Check size={16} /> Admins get no back-door access</li>
                <li><Check size={16} /> Changes apply on the next question</li>
              </ul>
            </Reveal>
            <Reveal delay={0.1}><div className="panel"><AccessDemo /></div></Reveal>
          </div>

          <div className="split flip">
            <Reveal className="split-text">
              <h3>Says &ldquo;I don&apos;t know&rdquo; when it should.</h3>
              <p>If the passages you can read don&apos;t cover the question, Askwarrant stops before calling the model. No confident-sounding guesses.</p>
              <Link href={start} className="btn">Try asking something off-limits <ArrowRight size={15} /></Link>
            </Reveal>
            <Reveal delay={0.1}><div className="panel"><RefuseDemo /></div></Reveal>
          </div>

          <div className="split">
            <Reveal className="split-text">
              <h3>Every change is measured.</h3>
              <p>An 85-question test set runs in CI. A prompt or retrieval change that lowers accuracy, or lets a restricted passage through, fails the build.</p>
              <ul>
                <li><Check size={16} /> Retrieval, answers, refusals and citations scored</li>
                <li><Check size={16} /> Regressions over 3 points fail</li>
              </ul>
            </Reveal>
            <Reveal delay={0.1}><div className="panel"><EvalDemo /></div></Reveal>
          </div>
        </div>
      </section>

      <section className="section" id="platform">
        <div className="container">
          <Reveal className="section-intro">
            <h2>Everything underneath, done properly.</h2>
            <p>The parts you don&apos;t see are what make the answers trustworthy.</p>
          </Reveal>
          <BentoGrid />
        </div>
      </section>

      <section className="section" id="faq">
        <div className="container faq-wrap">
          <Reveal className="section-intro"><h2>Questions</h2><p>Anything else? It&apos;s all in the README.</p></Reveal>
          <Reveal className="faq">
            {FAQ.map(([q, a]) => <details key={q}><summary>{q} <Plus size={18} /></summary><p>{a}</p></details>)}
          </Reveal>
        </div>
      </section>

      <div className="container">
        <Reveal className="panel cta-panel">
          <h2>See it answer differently for different people.</h2>
          <p>Sign in as Bob, then as Carol, and ask the same question.</p>
          <div className="actions"><Link href={start} className="btn primary lg">{startLabel}</Link></div>
        </Reveal>
      </div>

      <SiteFooter />
    </>
  );
}
