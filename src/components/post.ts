/** POSTs JSON and returns the reply, with `error` set to a readable message if it failed. */
export async function postJson(url: string, body: object): Promise<{ error?: string; next?: string }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    return res.ok ? data : { error: data.error ?? "Something went wrong. Please try again." };
  } catch { return { error: "Couldn't reach the server. Check your connection and try again." }; }
}
