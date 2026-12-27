import type { SourceType } from "../parse";

export type Provider = "notion" | "slack" | "drive";
export interface Item { id: string; title: string; /** Changes when the content may have. */ version: string; url: string | null }
export interface Content { type: SourceType; markdown: string; file?: { name: string; mime: string; bytes: Uint8Array } }
export interface Source {
  /** Everything to import now. `complete` is false when there was more than the limit. */
  list(): Promise<{ items: Item[]; complete: boolean }>;
  read(item: Item): Promise<Content>;
  /** Asked about an imported item that `list` no longer returned. */
  gone(id: string): Promise<boolean>;
}
/** Per connection, so one large workspace can't fill the database. */
export const MAX_ITEMS = 500;
