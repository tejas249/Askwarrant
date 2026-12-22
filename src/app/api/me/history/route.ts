import { apiUser, handle } from "@/lib/api";
import { deleteHistory } from "@/lib/privacy";

/** DELETE /api/me/history — permanently deletes the signed-in person's questions, answers and ratings. */
export async function DELETE() {
  const a = await apiUser();
  if ("error" in a) return a.error;
  return handle(async () => ({ deleted: await deleteHistory(a.db, a.user.id) }));
}
