import crypto from "node:crypto";
import { signToken, readToken } from "./auth";

/**
 * Google and Microsoft sign-in (OpenID Connect, authorization code + PKCE).
 *
 * The ID token comes straight from the provider's token endpoint over TLS, authenticated with our
 * client secret, so per OIDC Core 3.1.3.7 its signature check may be replaced by TLS server
 * validation. We still check iss, aud, exp and nonce.
 */

export type ProviderId = "google" | "microsoft";
export const PROVIDERS: ProviderId[] = ["google", "microsoft"];

/** Microsoft's tenant for personal (outlook.com, hotmail.com, live.com) accounts. */
export const MS_CONSUMER_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";

export interface Profile {
  provider: ProviderId;
  /** Stable per-provider user id. */
  subject: string;
  email: string;
  /** True only when the provider vouches that this user owns the email address. */
  emailVerified: boolean;
  name: string;
  /**
   * The company the account belongs to, as the provider proves it: the Google Workspace domain
   * (`hd`) or the Microsoft Entra tenant id (`tid`). null for personal accounts.
   */
  tenant: string | null;
}

interface ProviderConfig {
  clientId: string;
  clientSecret: string;
  authorizeUrl: string;
  tokenUrl: string;
  extraParams: Record<string, string>;
}

function providerConfig(p: ProviderId): ProviderConfig | null {
  if (p === "google") {
    const clientId = process.env.GOOGLE_CLIENT_ID, clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) return null;
    return {
      clientId, clientSecret,
      authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
      tokenUrl: "https://oauth2.googleapis.com/token",
      extraParams: { prompt: "select_account" },
    };
  }
  const clientId = process.env.MICROSOFT_CLIENT_ID, clientSecret = process.env.MICROSOFT_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  // "common" = any work/school or personal account; "organizations" = work/school only.
  const tenant = process.env.MICROSOFT_TENANT || "common";
  return {
    clientId, clientSecret,
    authorizeUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`,
    tokenUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
    extraParams: { prompt: "select_account" },
  };
}

export const isProvider = (p: string): p is ProviderId => (PROVIDERS as string[]).includes(p);
export const enabledProviders = (): ProviderId[] => PROVIDERS.filter((p) => providerConfig(p));

const rand = () => crypto.randomBytes(32).toString("base64url");
const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("base64url");

export const STATE_COOKIE = "aw_oauth";
export interface OAuthState { p: ProviderId; state: string; nonce: string; verifier: string; next: string }

/** Only same-site paths, so the post-login redirect can't be pointed at another site. */
export function safeNext(next: string | null | undefined): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/ask";
}

export function startAuth(p: ProviderId, redirectUri: string, next?: string | null) {
  const cfg = providerConfig(p);
  if (!cfg) throw new Error(`${p} sign-in is not configured`);
  const st: OAuthState = { p, state: rand(), nonce: rand(), verifier: rand(), next: safeNext(next) };
  const url = new URL(cfg.authorizeUrl);
  for (const [k, v] of Object.entries({
    client_id: cfg.clientId, redirect_uri: redirectUri, response_type: "code", scope: "openid email profile",
    state: st.state, nonce: st.nonce, code_challenge: sha256(st.verifier), code_challenge_method: "S256",
    ...cfg.extraParams,
  })) url.searchParams.set(k, v);
  return { url: url.toString(), cookie: signToken(st, 10 * 60) };
}

export const readState = (cookie: string | undefined) => readToken<OAuthState>(cookie);

export async function finishAuth(p: ProviderId, code: string, redirectUri: string, st: OAuthState): Promise<Profile> {
  const cfg = providerConfig(p);
  if (!cfg) throw new Error(`${p} sign-in is not configured`);
  const res = await fetch(cfg.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "authorization_code", code, redirect_uri: redirectUri,
      client_id: cfg.clientId, client_secret: cfg.clientSecret, code_verifier: st.verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || typeof body.id_token !== "string") {
    throw new Error(`token exchange failed (${res.status}${body.error ? `: ${body.error}` : ""})`);
  }
  return profileFromClaims(p, decodeJwt(body.id_token), { clientId: cfg.clientId, nonce: st.nonce });
}

export function decodeJwt(jwt: string): Record<string, any> {
  const part = jwt.split(".")[1];
  if (!part) throw new Error("malformed id_token");
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

const truthy = (v: unknown) => v === true || v === "true" || v === 1 || v === "1";

/** Validates the ID token's claims and maps them to a Profile. Exported for tests. */
export function profileFromClaims(p: ProviderId, c: Record<string, any>, expect: { clientId: string; nonce: string; now?: number }): Profile {
  const now = expect.now ?? Date.now() / 1000;
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes(expect.clientId)) throw new Error("id_token audience mismatch");
  if (typeof c.exp !== "number" || c.exp < now - 60) throw new Error("id_token expired");
  if (c.nonce !== expect.nonce) throw new Error("id_token nonce mismatch");
  if (typeof c.sub !== "string" || !c.sub) throw new Error("id_token has no subject");

  if (p === "google") {
    if (c.iss !== "https://accounts.google.com" && c.iss !== "accounts.google.com") throw new Error("id_token issuer mismatch");
    const email = String(c.email ?? "").toLowerCase();
    if (!email) throw new Error("Google account has no email");
    const emailVerified = truthy(c.email_verified);
    return {
      provider: p, subject: c.sub, email, emailVerified, name: String(c.name || email.split("@")[0]),
      // `hd` is only present for Google Workspace accounts, and Google sets it from the verified domain.
      tenant: emailVerified && typeof c.hd === "string" && c.hd ? c.hd.toLowerCase() : null,
    };
  }

  const tid = String(c.tid ?? "");
  if (!tid || c.iss !== `https://login.microsoftonline.com/${tid}/v2.0`) throw new Error("id_token issuer mismatch");
  const email = String(c.email || c.preferred_username || "").toLowerCase();
  if (!email.includes("@")) throw new Error("Microsoft account has no email");
  return {
    // oid is the user's id within the tenant; tid:oid is unique and stable across apps.
    provider: p, subject: c.oid ? `${tid}:${c.oid}` : c.sub, email,
    // Entra lets tenant admins set any email on a user, so only trust it when Microsoft says the
    // domain owner verified it (optional claim xms_edov), or for personal accounts it manages itself.
    emailVerified: truthy(c.xms_edov) || (tid === MS_CONSUMER_TENANT && !!c.email),
    name: String(c.name || email.split("@")[0]),
    tenant: tid === MS_CONSUMER_TENANT ? null : tid,
  };
}
