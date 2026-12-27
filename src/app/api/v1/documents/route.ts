import { keyUser } from "@/lib/api-keys";
import { addDocument, listDocuments } from "@/lib/documents-api";

export const maxDuration = 60;

/** GET /api/v1/documents — the documents this person can read. */
export async function GET(req: Request) {
  const a = await keyUser(req);
  return "error" in a ? a.error : listDocuments(a.db, a.user);
}

/** POST /api/v1/documents — multipart: file, title?, visibility=groups&groupIds=…? Same title replaces the text. */
export async function POST(req: Request) {
  const a = await keyUser(req);
  return "error" in a ? a.error : addDocument(req, a.db, a.user);
}
