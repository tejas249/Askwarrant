/** Runs once, before the server takes requests. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { config } = await import("./lib/config");
  void config.authSecret; // throws in production when it isn't set, so no page is served
}
