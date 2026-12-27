import { call, ConnectError } from "./http";
import { MAX_ITEMS, type Item, type Source } from "./types";

async function get(token: string, method: string, params: Record<string, string> = {}): Promise<any> {
  const res = await call("Slack", `https://slack.com/api/${method}?${new URLSearchParams(params)}`, { headers: { authorization: `Bearer ${token}` } });
  const r = await res.json();
  if (r.ok) return r;
  if (r.error === "missing_scope") throw new ConnectError(`The Slack app needs another permission: ${r.needed}. Add it, then reinstall the app.`);
  if (["invalid_auth", "token_revoked", "account_inactive", "not_authed"].includes(r.error)) throw new ConnectError("Slack no longer accepts this connection. Disconnect it and connect again.");
  throw new ConnectError(`Slack returned an error (${String(r.error).slice(0, 60)}).`);
}
async function all(token: string, method: string, params: Record<string, string>, key: string, max: number): Promise<any[]> {
  const out: any[] = [];
  let cursor = "";
  do {
    const r = await get(token, method, { ...params, limit: "200", ...(cursor ? { cursor } : {}) });
    out.push(...(r[key] ?? [])); cursor = r.response_metadata?.next_cursor ?? "";
  } while (cursor && out.length < max);
  return out;
}

export async function checkSlack(token: string): Promise<string> { return (await get(token, "auth.test")).team ?? "Slack"; }

export const slackText = (text: string, names: Map<string, string>) => text
  .replace(/<@(\w+)(?:\|[^>]*)?>/g, (_, id) => `@${names.get(id) ?? "someone"}`)
  .replace(/<#\w+\|([^>]*)>/g, "#$1").replace(/<!(\w+)[^>]*>/g, "@$1")
  .replace(/<([^|>]+)\|([^>]+)>/g, "$2 ($1)").replace(/<([^>]+)>/g, "$1")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

const MONTHS = 3, DAY = 86_400_000;
const monthStart = (now: number, back: number) => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1); };

/** Public channels the Slack app was added to: one document per channel and month, for the last three months. */
export function slack(token: string, now = Date.now()): Source {
  let channels: Promise<any[]> | undefined, names: Promise<Map<string, string>> | undefined;
  const getChannels = () => (channels ??= all(token, "users.conversations", { types: "public_channel", exclude_archived: "true" }, "channels", 1000));
  const getNames = () => (names ??= all(token, "users.list", {}, "members", 20_000).then((m) => new Map(m.map((u) => [u.id, u.profile?.display_name || u.real_name || u.name]))));
  return {
    async list() {
      const items: Item[] = [];
      for (const c of await getChannels()) for (let back = 0; back < MONTHS; back++) {
        const start = monthStart(now, back), month = new Date(start).toISOString().slice(0, 7);
        // Late edits and replies are common just after a month ends; after a week it counts as settled.
        const settled = back > 0 && now > monthStart(now, back - 1) + 7 * DAY;
        items.push({ id: `${c.id}:${month}`, title: `Slack #${c.name} ${month}`, version: settled ? "settled" : new Date(now).toISOString().slice(0, 13), url: null });
      }
      return { items: items.slice(0, MAX_ITEMS), complete: items.length <= MAX_ITEMS };
    },
    async read(item) {
      const [channel, month] = item.id.split(":"), start = Date.parse(`${month}-01T00:00:00Z`), d = new Date(start);
      const range = { oldest: String(start / 1000), latest: String(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000) };
      const who = await getNames();
      const real = (m: any) => m.text && (!m.subtype || ["thread_broadcast", "file_share", "bot_message", "me_message"].includes(m.subtype));
      const messages = (await all(token, "conversations.history", { channel, ...range }, "messages", 5000)).filter((m) => real(m) || m.reply_count).sort((a, b) => a.ts - b.ts);
      const line = (m: any) => `**${who.get(m.user) ?? m.username ?? "Someone"}** (${new Date(m.ts * 1000).toISOString().slice(11, 16)}): ${slackText(m.text, who)}`;
      const out: string[] = [];
      let day = "";
      for (const m of messages) {
        const on = new Date(m.ts * 1000).toLocaleDateString("en", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
        if (on !== day) out.push(`## ${(day = on)}`);
        if (real(m)) out.push(line(m));
        if (m.reply_count) {
          const replies = (await all(token, "conversations.replies", { channel, ts: m.ts }, "messages", 500)).filter((r) => r.ts !== m.ts && real(r));
          if (replies.length) out.push(replies.map((r) => `> ${line(r).replace(/\n/g, "\n> ")}`).join("\n>\n"));
        }
      }
      return { type: "slack", markdown: out.join("\n\n") };
    },
    // Older months stay for as long as the app is in the channel.
    async gone(id) { const c = id.split(":")[0]; return !(await getChannels()).some((x) => x.id === c); },
  };
}
