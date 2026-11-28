import type { ProofInfo } from "../types";

/** Details panel: what the posted bytes actually are. */
export function ProofBytes({ p }: { p: ProofInfo }) {
  const other = p.total_bytes - p.seal_bytes - p.journal_bytes;
  const seg = [
    { label: "proof", bytes: p.seal_bytes, tone: "bg-proof", note: `${p.kind}: three elliptic-curve points (A, B, C). Checks in milliseconds.` },
    { label: "public output", bytes: p.journal_bytes, tone: "bg-good", note: `Old root, new root, ${p.journal.num_txs} transfers. Padded: the zkVM stores each byte in a 4-byte slot.` },
    { label: "what was proven", bytes: other, tone: "bg-muted", note: `Which program ran (${p.image_id_matches ? "matches ours" : "NOT ours"}), that it finished normally, and packaging.` },
  ];
  return (
    <div className="grid gap-3">
      <div className="flex h-2 overflow-hidden rounded-full" aria-hidden>
        {seg.map((s) => <div key={s.label} className={s.tone} style={{ width: `${(100 * s.bytes) / p.total_bytes}%` }} />)}
      </div>
      <ul className="grid gap-2">
        {seg.map((s) => (
          <li key={s.label} className="grid grid-cols-[0.5rem_1fr] gap-2 text-sm">
            <span className={`mt-1.5 h-2 w-2 rounded-full ${s.tone}`} aria-hidden />
            <span>
              <span className="font-medium">{s.label} · {s.bytes} bytes.</span> <span className="text-muted">{s.note}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
