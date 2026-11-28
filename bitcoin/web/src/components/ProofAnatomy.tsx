import { short } from "../api";
import type { ProveReport } from "../types";
import { RootCalc } from "./RootCalc";

function Box({ tag, title, children }: { tag: string; title: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-2 rounded-xl bg-sunken p-4">
      <span className="text-xs font-medium uppercase tracking-wide text-muted">{tag}</span>
      <h4 className="text-[15px] font-semibold">{title}</h4>
      {children}
    </div>
  );
}

/** Main view: the Sudoku framing with this batch's real data. */
export function ProofSummary({ r, cached }: { r: ProveReport; cached?: boolean }) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      <Box tag="Public" title="The puzzle">
        <dl className="grid gap-1.5 text-sm">
          <div className="flex justify-between gap-2"><dt className="text-muted">program</dt><dd className="font-mono text-xs">{short(r.image_id, 8)}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-muted">start root</dt><dd className="font-mono text-xs">{short(r.old_root, 8)}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-muted">end root</dt><dd className="font-mono text-xs">{short(r.new_root, 8)}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-muted">transfers</dt><dd>{r.num_txs}</dd></div>
        </dl>
      </Box>
      <Box tag="Private" title="The solution">
        <div className="grid gap-1 text-sm">
          {r.state_before.accounts.map((a) => (
            <div key={a.name} className="flex justify-between"><span className="text-muted">{a.name}</span><span className="tabular">{a.balance}</span></div>
          ))}
          <div className="my-1 border-t border-line" />
          {r.txs.map((t, i) => (
            <div key={i} className="flex justify-between"><span>{t.from} → {t.to}</span><span className="tabular">{t.amount}</span></div>
          ))}
        </div>
      </Box>
      <Box tag="Proof" title="“I know a solution”">
        <p className="text-sm text-muted">Transfers that follow the rules and turn the start root into the end root.</p>
        <p className="text-sm">
          <span className="text-2xl font-semibold tabular">{r.proof_bytes?.toLocaleString()}</span> bytes
        </p>
        <p className="text-xs text-muted">{cached ? "reused from an earlier run" : `made in ${r.seconds?.toFixed(0)} seconds`}</p>
      </Box>
    </div>
  );
}

/** Details panel: what proving did, and how the roots are computed. */
export function ProofDetails({ r }: { r: ProveReport }) {
  const steps = [
    ["Run", `The zkVM ran the program on the private inputs, recording all ${r.cycles?.toLocaleString() ?? "?"} RISC-V steps.`],
    ["Prove (STARK)", "Proved every step followed the CPU's rules. No trusted setup, but hundreds of KB."],
    ["Shrink", "A second program checked that proof inside the zkVM, leaving a much smaller STARK."],
    ["Wrap (Groth16)", "Turned it into a 256-byte SNARK that checks in milliseconds. Uses a one-time trusted setup."],
  ];
  return (
    <div className="grid gap-5">
      <ol className="grid gap-3">
        {steps.map(([t, d], i) => (
          <li key={t} className="grid grid-cols-[1.25rem_1fr] gap-2 text-sm">
            <span className="text-muted tabular">{i + 1}</span>
            <span><span className="font-medium">{t}.</span> <span className="text-muted">{d}</span></span>
          </li>
        ))}
      </ol>
      <div className="grid gap-4">
        <p className="text-sm text-muted">
          A root is SHA-256 over every account: its name as bytes, a <code className="font-mono">00</code> gap, and its balance as 8 bytes (smallest byte first).
          Change any balance and the root changes completely.
        </p>
        <RootCalc title="Start root" state={r.state_before} root={r.old_root} />
        {r.state_after && r.new_root && <RootCalc title="End root" state={r.state_after} root={r.new_root} />}
        <p className="text-xs text-muted">Production rollups use a Merkle tree instead of one flat hash.</p>
      </div>
    </div>
  );
}
