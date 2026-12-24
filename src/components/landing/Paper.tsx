/** Pieces of the paper look shared by the landing page. All decoration, hidden from screen readers. */

/** A sheet with its top right corner folded over. */
export function Sheet({ children }: { children: React.ReactNode }) {
  return (
    <div className="sheet">
      <div className="sheet-in">{children}</div>
      <svg className="fold" viewBox="0 0 76 76" aria-hidden="true">
        <path d="M.5 .5V64a11.5 11.5 0 0 0 11.5 11.5h63.5Z" fill="var(--blue)" stroke="var(--ink)" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}

export const Node = () => <i className="node" aria-hidden="true" />;

/** Faint lines down both sides of a band, with squares on them. */
export const Rails = () => <div className="rails" aria-hidden="true"><Node /><Node /><Node /></div>;
