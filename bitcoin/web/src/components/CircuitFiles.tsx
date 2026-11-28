import type { CircuitInfo } from "../types";

/** Details panel: from Rust source to the RISC-V program the zkVM runs. */
export function CircuitFlow({ info }: { info?: CircuitInfo }) {
  const flow = [
    ["Rust", "main.rs plus the rules in lib.rs"],
    ["RISC-V", info ? `compiled to a ${(info.elfBytes / 1024).toFixed(0)} KB program of CPU instructions` : "compiled to CPU instructions"],
    ["zkVM", "RISC Zero runs it like a CPU and records every step, so it can prove them"],
    ["Image ID", "a fingerprint of the compiled program; any code change gives a new one"],
  ];
  return (
    <div className="grid gap-4">
      <ol className="grid gap-2">
        {flow.map(([t, d], i) => (
          <li key={t} className="grid grid-cols-[1.25rem_1fr] gap-2 text-sm">
            <span className="text-muted tabular">{i + 1}</span>
            <span><span className="font-medium">{t}.</span> <span className="text-muted">{d}</span></span>
          </li>
        ))}
      </ol>
      {info?.mainExcerpt && (
        <div className="grid gap-1.5">
          <h4 className="text-xs font-medium uppercase tracking-wide text-muted">First instructions of main()</h4>
          <pre className="max-h-48 overflow-auto rounded-xl bg-sunken p-3 font-mono text-[10.5px] leading-relaxed">{info.mainExcerpt}</pre>
        </div>
      )}
    </div>
  );
}
