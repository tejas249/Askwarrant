import { after, NextResponse } from "next/server";
import { apiUser, handle, isUuid } from "@/lib/api";
import { addPart, finishUpload, PART_BYTES, processUpload, uploadStatus } from "@/lib/uploads";

export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };
const notFound = () => NextResponse.json({ error: "Upload not found" }, { status: 404 });

/** PUT /api/uploads/:id?part=0 with the bytes of that part. */
export async function PUT(req: Request, ctx: Ctx) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  const n = Number(new URL(req.url).searchParams.get("part"));
  if (!isUuid(id)) return notFound();
  if (!Number.isInteger(n) || Number(req.headers.get("content-length") ?? 0) > PART_BYTES) return NextResponse.json({ error: "bad part" }, { status: 400 });
  return handle(async () => addPart(a.db, a.user, id, n, new Uint8Array(await req.arrayBuffer())));
}

/** POST /api/uploads/:id — every part is sent; reading and indexing carry on after this reply. */
export async function POST(_: Request, ctx: Ctx) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  if (!isUuid(id)) return notFound();
  const res = await handle(() => finishUpload(a.db, a.user, id));
  if (res.ok) after(() => processUpload(a.db, id));
  return res;
}

/** GET /api/uploads/:id — how it's going. Also restarts one whose server went away. */
export async function GET(_: Request, ctx: Ctx) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { id } = await ctx.params;
  const s = isUuid(id) ? await uploadStatus(a.db, a.user, id) : null;
  if (!s) return notFound();
  if (s.stuck) after(() => processUpload(a.db, id));
  return NextResponse.json({ status: s.status, result: s.result, error: s.error });
}
