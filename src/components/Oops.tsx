import Link from "next/link";

/** The message shown in place of a page that is missing or broke. */
export function Oops({ title, text, href, label, retry }: { title: string; text: string; href: string; label: string; retry?: () => void }) {
  return (
    <div className="oops">
      <h1>{title}</h1>
      <p className="sub">{text}</p>
      <div className="oops-btns">
        {retry && <button className="primary" onClick={retry}>Try again</button>}
        <Link className={retry ? "btn" : "btn primary"} href={href}>{label}</Link>
      </div>
    </div>
  );
}
