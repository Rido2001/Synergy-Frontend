export function Logo() {
  return (
    <span className="grid size-9 place-items-center rounded-md bg-primary text-primary-foreground shadow-glow">
      <svg viewBox="0 0 24 24" className="size-5" fill="none" aria-hidden>
        <path
          d="M7 15.5A4.5 4.5 0 0 1 11.5 11h1A4.5 4.5 0 0 0 17 6.5"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <circle cx="6" cy="17" r="2.6" fill="currentColor" />
        <circle cx="18" cy="7" r="2.6" fill="currentColor" />
      </svg>
    </span>
  );
}