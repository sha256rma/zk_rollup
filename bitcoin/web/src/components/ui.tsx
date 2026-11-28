import type { ReactNode } from "react";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-line bg-surface p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)] ${className}`}>{children}</section>;
}

type Tone = "primary" | "danger" | "plain";
export function Button({
  onClick,
  busy,
  disabled,
  tone = "primary",
  children,
}: {
  onClick: () => void;
  busy?: boolean;
  disabled?: boolean;
  tone?: Tone;
  children: ReactNode;
}) {
  const tones: Record<Tone, string> = {
    primary: "bg-proof text-white",
    danger: "bg-bad text-white",
    plain: "bg-sunken text-ink",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy || disabled}
      className={`justify-self-start rounded-full px-5 py-2.5 text-sm font-medium transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-proof disabled:opacity-40 ${tones[tone]}`}
    >
      {busy ? "Working…" : children}
    </button>
  );
}

/** A file in the demo folder: view it in the browser, or open it in VS Code. */
export function FileLink({ path, label, rootDir }: { path: string; label?: string; rootDir?: string }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5 text-sm">
      <a href={`/files/${path}`} target="_blank" rel="noreferrer" className="min-w-0 break-all text-proof hover:underline">
        {label ?? path}
      </a>
      {rootDir && (
        <a href={`vscode://file/${rootDir}/${path}`} className="shrink-0 text-xs text-muted hover:text-ink">
          Open in VS Code ↗
        </a>
      )}
    </li>
  );
}

export function Links({ title = "Files", children }: { title?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <h4 className="text-xs font-medium uppercase tracking-wide text-muted">{title}</h4>
      <ul className="divide-y divide-line">{children}</ul>
    </div>
  );
}

/** A labelled group inside the details panel. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-3 border-t border-line pt-5 first:border-t-0 first:pt-0">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="text-sm leading-relaxed text-muted">{children}</p>;
}
