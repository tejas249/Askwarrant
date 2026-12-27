/** A problem worth showing to the person who owns the connection. */
export class ConnectError extends Error {}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** fetch with a timeout, waiting out short rate limits. 404 is returned; other failures throw. */
export async function call(app: string, url: string, init: RequestInit = {}): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try { res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) }); }
    catch { throw new ConnectError(`Couldn't reach ${app}. Please try again later.`); }
    if (res.ok || res.status === 404) return res;
    const after = Number(res.headers.get("retry-after")) || 2;
    if ((res.status === 429 || res.status >= 500) && attempt < 3 && after <= 15) { await wait(after * 1000); continue; }
    if (res.status === 401) throw new ConnectError(`${app} no longer accepts this connection. Disconnect it and connect again.`);
    if (res.status === 403) throw new ConnectError(`${app} refused access. Check the connection's permissions there.`);
    if (res.status === 429) throw new ConnectError(`${app} is limiting requests right now. The rest will follow on the next sync.`);
    throw new ConnectError(`${app} returned an error (${res.status}). Please try again later.`);
  }
}
