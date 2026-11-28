import { short } from "../api";
import type { PostedBatch, VerifyReport } from "../types";

export function Check({ ok, children }: { ok: boolean | undefined; children: React.ReactNode }) {
  return (
    <li className={`flex gap-2 text-sm ${ok === undefined ? "text-muted" : ok ? "text-good" : "text-bad"}`}>
      <span aria-hidden className="font-mono">{ok === undefined ? "·" : ok ? "✔" : "✘"}</span>
      <span className="min-w-0 break-words">{children}</span>
    </li>
  );
}

/** One card per batch found on Bitcoin, with the checks that decide it. */
export function VerifyResult({ report, posted }: { report: VerifyReport; posted: PostedBatch[] }) {
  return (
    <div className="grid gap-3">
      <p className="text-xs text-muted">Read {report.tip} Bitcoin blocks, starting from the rollup's first root {short(report.genesis_root, 8)}.</p>
      {report.batches.length === 0 && <p className="text-sm">No rollup batches on Bitcoin yet.</p>}
      {report.batches.map((b) => {
        const replay = posted.find((p) => p.n === b.batch)?.replay;
        const stale = b.proof_valid && b.links === false;
        return (
          <ol key={b.batch} className={`grid gap-1.5 rounded-xl p-4 ${b.accepted ? "bg-good-soft" : "bg-bad-soft"}`}>
            <li className="pb-1 text-sm font-semibold">
              Batch #{b.batch}, found in Bitcoin block #{b.height}
              {replay && <span className="ml-2 rounded bg-bad px-1.5 py-0.5 font-mono text-[11px] text-surface">old proof re-posted</span>}
            </li>
            {b.tampered && <Check ok={false}>Someone changed the claimed result to {short(b.forged_new_root, 8)} (mallory: 1,000,000 sats)</Check>}
            <Check ok={b.proof_valid}>
              {b.proof_valid
                ? "The proof checks out: our rollup program really produced this result"
                : "The proof does not match the claimed result, so it proves nothing"}
            </Check>
            {b.proof_valid && (
              <Check ok={b.links}>
                {stale
                  ? `It starts from ${short(b.claimed_old_root, 8)}, but we are already at ${short(b.root_before, 8)}: it doesn't continue our history`
                  : `It continues from the root we had: ${short(b.root_before, 8)}`}
              </Check>
            )}
            <Check ok={!!b.accepted}>
              {b.accepted
                ? `Accepted ${b.num_txs} transfer(s). New state root: ${short(b.root_after, 8)}`
                : `Rejected. Our state root stays ${short(b.root_before, 8)}`}
            </Check>
          </ol>
        );
      })}
    </div>
  );
}
