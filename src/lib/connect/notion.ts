import { call, ConnectError } from "./http";
import { MAX_ITEMS, type Item, type Source } from "./types";

const API = "https://api.notion.com/v1";
const get = (token: string, path: string, body?: object) => call("Notion", API + path, {
  method: body ? "POST" : "GET", body: body && JSON.stringify(body),
  headers: { authorization: `Bearer ${token}`, "notion-version": "2026-03-11", "content-type": "application/json" },
});

export async function checkNotion(token: string): Promise<string> {
  const me = await (await get(token, "/users/me")).json();
  return me?.bot?.workspace_name || me?.name || "Notion";
}

const titleOf = (page: any): string => {
  const p: any = Object.values(page.properties ?? {}).find((x: any) => x?.type === "title");
  return (p?.title ?? []).map((t: any) => t.plain_text).join("").trim() || "Untitled";
};
/** Notion's own tags (<callout>, <page url=…>) carry no meaning for search; their text does. */
export const plainMarkdown = (md: string) => md.replace(/<unknown\b[^>]*\/?>/g, "").replace(/<br\s*\/?>/g, "\n")
  .replace(/<\/?(?:page|callout|columns?|details|summary|span|synced_block|synced_block_reference|table_of_contents|mention-[a-z]+|empty-block|database|data_source)\b[^>]*>/g, "")
  .replace(/^\t+/gm, (t) => "  ".repeat(t.length)).replace(/\n{3,}/g, "\n\n").trim();

/** Pages shared with an internal integration. Whoever shares a page in Notion decides what's imported. */
export function notion(token: string): Source {
  return {
    async list() {
      const items: Item[] = [];
      let cursor: string | undefined;
      do {
        const r = await (await get(token, "/search", { filter: { property: "object", value: "page" }, sort: { timestamp: "last_edited_time", direction: "descending" }, page_size: 100, start_cursor: cursor })).json();
        for (const p of r.results ?? []) if (!p.in_trash && !p.archived) items.push({ id: p.id, title: titleOf(p), version: p.last_edited_time, url: p.url ?? null });
        cursor = r.has_more ? r.next_cursor : undefined;
      } while (cursor && items.length < MAX_ITEMS);
      return { items: items.slice(0, MAX_ITEMS), complete: !cursor && items.length <= MAX_ITEMS };
    },
    async read(item) {
      const res = await get(token, `/pages/${item.id}/markdown?markdown_version=v2`);
      if (res.status === 404) throw new ConnectError("This page is no longer shared.");
      return { type: "notion", markdown: plainMarkdown(String((await res.json()).markdown ?? "")) };
    },
    // Search isn't a full inventory, so a missing page is looked up before it's dropped.
    async gone(id) {
      const res = await get(token, `/pages/${id}`);
      if (res.status === 404) return true;
      const p = await res.json();
      return !!(p.in_trash || p.archived);
    },
  };
}
