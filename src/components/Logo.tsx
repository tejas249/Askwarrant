/** Askwarrant mark: a speech bubble sealed with a check — answers you can trust. Monochrome. */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect x="1" y="1" width="30" height="30" rx="8" fill="#111111" />
      <path d="M9 10.5A2.5 2.5 0 0 1 11.5 8h9A2.5 2.5 0 0 1 23 10.5v7a2.5 2.5 0 0 1-2.5 2.5H15l-4.2 3.3c-.5.4-1.3 0-1.3-.6V20.4A2.5 2.5 0 0 1 9 18.5v-8Z" fill="#fff" />
      <path d="m12.6 14.2 2.3 2.3 4.6-4.6" stroke="#111111" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <span className="logo">
      <LogoMark size={size} />
      <span className="logo-word">Askwarrant</span>
    </span>
  );
}
