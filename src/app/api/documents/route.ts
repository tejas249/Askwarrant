import { apiUser } from "@/lib/api";
import { addDocument, listDocuments } from "@/lib/documents-api";

export const maxDuration = 60;

export async function GET() {
  const a = await apiUser();
  if ("error" in a) return a.error;
  return listDocuments(a.db, a.user);
}

/** One request, one file. The app itself uses /api/uploads, which copes with larger files. */
export async function POST(req: Request) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  return addDocument(req, a.db, a.user);
}
