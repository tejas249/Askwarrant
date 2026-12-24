"use client";
import { memo } from "react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

export interface CiteSource { n: number; chunkId: string; docTitle: string; heading: string | null }

/**
 * Renders a streamed answer as Markdown (lists, bold, code, tables…) and turns
 * each `[n]` that matches a retrieved source into a clickable citation chip.
 */
export const AnswerMarkdown = memo(function AnswerMarkdown({ text, sources, onOpen }: { text: string; sources: CiteSource[]; onOpen?: (chunkId: string) => void }) {
  const byN = new Map(sources.map((s) => [s.n, s]));
  // Rewrite [n] (not already a link) into a link with a private scheme the renderer picks up.
  const md = text.replace(/\[(\d+)\](?!\()/g, (m, n) => (byN.has(Number(n)) ? `[${n}](cite:${n})` : m));

  const components: Components = {
    a({ href, children }) {
      if (href?.startsWith("cite:")) {
        const src = byN.get(Number(href.slice(5)));
        if (!src) return <>{children}</>;
        const label = `${src.docTitle}${src.heading ? " › " + src.heading : ""}`;
        if (onOpen) return <button type="button" className="cite" title={label} aria-label={`Source ${src.n}: ${label}`} onClick={() => onOpen(src.chunkId)}>{src.n}</button>;
        return (
          <a className="cite" href={`/sources/${src.chunkId}`} target="_blank" rel="noreferrer"
            title={label}>{src.n}</a>
        );
      }
      return <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>;
    },
    table({ children }) { return <div className="md-table"><table>{children}</table></div>; },
  };

  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}
        urlTransform={(url) => (url.startsWith("cite:") ? url : defaultUrlTransform(url))}>
        {md}
      </ReactMarkdown>
    </div>
  );
});
