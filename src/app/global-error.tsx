"use client";
import { useEffect } from "react";
import "./globals.css";

/** Used when even the root layout fails, so it brings its own <html> and no fonts. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <html lang="en"><body><title>Something went wrong</title>
      <main className="oops-page"><div className="oops">
        <h1>Something went wrong</h1>
        <p className="sub">Askwarrant couldn&apos;t load. Trying again often fixes it.</p>
        <div className="oops-btns"><button className="primary" onClick={() => retry()}>Try again</button></div>
      </div></main>
    </body></html>
  );
}
