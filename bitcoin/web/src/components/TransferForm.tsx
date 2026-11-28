import { useState } from "react";
import type { Account, Transfer } from "../types";

/** Send one L2 transfer to the sequencer. */
export function TransferForm({
  accounts,
  onSend,
  disabled,
  idPrefix,
}: {
  accounts: Account[];
  onSend: (tx: Transfer) => void;
  disabled?: boolean;
  idPrefix: string;
}) {
  const names = accounts.map((a) => a.name);
  const [tx, setTx] = useState<Transfer>({ from: names[0] ?? "alice", to: names[1] ?? "bob", amount: 10 });
  const field = "rounded-lg border border-line bg-surface px-2.5 py-1.5";

  return (
    <form
      className="flex flex-wrap items-center gap-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        onSend(tx);
      }}
    >
      <select id={`${idPrefix}-from`} aria-label="from" className={field} value={tx.from} disabled={disabled} onChange={(e) => setTx({ ...tx, from: e.target.value })}>
        {names.map((n) => <option key={n}>{n}</option>)}
      </select>
      <span className="text-muted">→</span>
      <select id={`${idPrefix}-to`} aria-label="to" className={field} value={tx.to} disabled={disabled} onChange={(e) => setTx({ ...tx, to: e.target.value })}>
        {names.map((n) => <option key={n}>{n}</option>)}
      </select>
      <input
        id={`${idPrefix}-amount`}
        aria-label="amount in sats"
        type="number"
        min={1}
        className={`tabular w-24 ${field}`}
        value={tx.amount}
        disabled={disabled}
        onChange={(e) => setTx({ ...tx, amount: Number(e.target.value) })}
      />
      <span className="text-muted">sats</span>
      <button type="submit" disabled={disabled} className="rounded-full bg-proof px-4 py-1.5 font-sans text-sm font-medium text-white disabled:opacity-40">
        Send on L2
      </button>
    </form>
  );
}
