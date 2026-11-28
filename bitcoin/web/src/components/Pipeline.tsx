export type StageStatus = "idle" | "busy" | "ok" | "fail";
export type Stage = { key: string; label: string; sub: string; status: StageStatus; detail?: string };

const dot: Record<StageStatus, string> = {
  idle: "bg-line",
  busy: "bg-proof animate-pulse",
  ok: "bg-good",
  fail: "bg-bad",
};
const text: Record<StageStatus, string> = { idle: "text-muted", busy: "text-proof", ok: "text-ink", fail: "text-bad" };

/** L2 batch → circuit → Bitcoin → verifier, with where it stands or where it broke. */
export function Pipeline({ stages }: { stages: Stage[] }) {
  return (
    <ol className="grid grid-cols-2 gap-x-4 gap-y-4 md:grid-cols-4">
      {stages.map((s, i) => (
        <li key={s.key} className="grid min-w-0 content-start gap-1">
          <div className="flex items-center gap-2">
            <span className={`h-2 w-2 shrink-0 rounded-full ${dot[s.status]}`} aria-hidden />
            <span className={`text-sm font-semibold ${text[s.status]}`}>{s.label}</span>
            <span aria-hidden className={`ml-auto hidden text-line md:inline ${i === stages.length - 1 ? "invisible" : ""}`}>→</span>
          </div>
          <span className={`pl-4 text-xs ${s.status === "fail" ? "text-bad" : "text-muted"}`}>
            {s.status === "fail" ? "✘ " : ""}
            {s.detail ?? s.sub}
          </span>
        </li>
      ))}
    </ol>
  );
}
