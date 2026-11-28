import type { Account, Transfer } from "../types";

type Props = {
  accounts: Account[];
  txs: Transfer[];
  onChange: (txs: Transfer[]) => void;
  disabled?: boolean;
};

export function BatchEditor({ accounts, txs, onChange, disabled }: Props) {
  const names = accounts.map((a) => a.name);
  const update = (i: number, patch: Partial<Transfer>) =>
    onChange(txs.map((t, j) => (j === i ? { ...t, ...patch } : t)));

  return (
    <div className="grid gap-2">
      {txs.map((t, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 font-mono text-sm">
          <select
            id={`tx-${i}-from`}
            aria-label="from"
            className="rounded border border-line bg-surface px-2 py-1"
            value={t.from}
            disabled={disabled}
            onChange={(e) => update(i, { from: e.target.value })}
          >
            {names.map((n) => <option key={n}>{n}</option>)}
          </select>
          <span className="text-muted">→</span>
          <select
            id={`tx-${i}-to`}
            aria-label="to"
            className="rounded border border-line bg-surface px-2 py-1"
            value={t.to}
            disabled={disabled}
            onChange={(e) => update(i, { to: e.target.value })}
          >
            {names.map((n) => <option key={n}>{n}</option>)}
          </select>
          <input
            id={`tx-${i}-amount`}
            aria-label="amount in sats"
            type="number"
            min={0}
            className="tabular w-24 rounded border border-line bg-surface px-2 py-1"
            value={t.amount}
            disabled={disabled}
            onChange={(e) => update(i, { amount: Number(e.target.value) })}
          />
          <span className="text-muted">sats</span>
          <button
            type="button"
            className="ml-auto rounded px-2 py-1 text-muted hover:bg-sunken hover:text-ink disabled:opacity-40"
            disabled={disabled || txs.length === 1}
            onClick={() => onChange(txs.filter((_, j) => j !== i))}
            aria-label={`Remove transfer ${i + 1}`}
          >
            ✕
          </button>
        </div>
      ))}
      <button
        type="button"
        className="justify-self-start rounded border border-dashed border-line px-3 py-1 text-sm text-muted hover:text-ink disabled:opacity-40"
        disabled={disabled}
        onClick={() => onChange([...txs, { from: names[0], to: names[1] ?? names[0], amount: 1 }])}
      >
        + Add transfer
      </button>
    </div>
  );
}
