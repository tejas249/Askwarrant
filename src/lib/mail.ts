import nodemailer from "nodemailer";

export interface Mail { to: string; subject: string; text: string; html: string }

const smtp = () => {
  const { SMTP_HOST: host, SMTP_USER: user, SMTP_PASS: pass, EMAIL_FROM } = process.env;
  if (!host) return null;
  const port = Number(process.env.SMTP_PORT) || 465;
  return { host, port, secure: port === 465, requireTLS: port !== 465 && !isLocal(host), auth: user ? { user, pass } : undefined, from: EMAIL_FROM || user || "" };
};
const isLocal = (host: string) => host === "localhost" || host === "127.0.0.1";

/** Without an email server, development prints emails to the terminal and production has none. */
export const emailEnabled = () => (smtp() ? !!smtp()!.from : process.env.NODE_ENV !== "production");
export const emailHost = () => smtp()?.host ?? null;

export async function sendMail(m: Mail): Promise<void> {
  const s = smtp();
  if (!s) {
    // Never in production: these emails contain working sign-in links.
    if (process.env.NODE_ENV === "production") throw new Error("email isn't set up");
    console.log(`\n[email] to ${m.to}: ${m.subject}\n${m.text}\n`);
    return;
  }
  const { from, ...transport } = s;
  await nodemailer.createTransport({ ...transport, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 })
    .sendMail({ from, to: m.to, subject: m.subject, text: m.text, html: m.html });
}

/** A short plain email, as text and HTML. The caller's text is fixed wording, never user input. */
export function letter(to: string, subject: string, lines: string[], button?: { label: string; url: string }): Mail {
  const p = (s: string) => `<p style="margin:0 0 16px">${s}</p>`;
  return {
    to, subject,
    text: [...lines.slice(0, 1), ...(button ? [`${button.label}: ${button.url}`] : []), ...lines.slice(1)].join("\n\n"),
    html: `<div style="font:15px/1.6 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#111;max-width:480px;padding:24px">` +
      `<p style="margin:0 0 24px;font-weight:600">Askwarrant</p>` + p(lines[0]) +
      (button ? `<p style="margin:0 0 24px"><a href="${button.url}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:11px 18px;border-radius:10px">${button.label}</a></p>` : "") +
      lines.slice(1).map((l) => `<p style="margin:0 0 12px;color:#666;font-size:13px">${l}</p>`).join("") + `</div>`,
  };
}
