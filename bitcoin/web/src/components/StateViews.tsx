import { short } from "../api";
import type { State } from "../types";

/** Every L2 balance: what the latest proof covers vs. what the sequencer shows live. */
export function Balances({ proven, live }: { proven: State; live: State }) {
  return (
    <table className="tabular w-full text-sm">
      <thead>
        <tr className="text-left text-xs text-muted">
          <th className="pb-2 font-normal">account</th>
          <th className="pb-2 text-right font-normal">in latest proof</th>
          <th className="pb-2 text-right font-normal">live</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {proven.accounts.map((a) => {
          const b = live.accounts.find((x) => x.name === a.name)?.balance ?? a.balance;
          const d = b - a.balance;
          return (
            <tr key={a.name}>
              <td className="py-2">{a.name}</td>
              <td className="py-2 text-right text-muted">{a.balance}</td>
              <td className="py-2 text-right font-medium">
                {b}
                {d !== 0 && <span className={`ml-1.5 text-xs ${d > 0 ? "text-good" : "text-bad"}`}>{d > 0 ? "+" : ""}{d}</span>}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Do sequencer, prover and verifier agree on the state root? */
export function Roots({ live, proven, accepted }: { live: string; proven: string; accepted?: string }) {
  const rows = [
    { who: "Sequencer", what: "live balances", root: live },
    { who: "Prover", what: "latest proof", root: proven },
    { who: "Verifier", what: "accepted from Bitcoin", root: accepted },
  ];
  return (
    <dl className="grid gap-2 text-sm">
      {rows.map((r) => {
        const agrees = r.root === live;
        return (
          <div key={r.who} className="flex items-baseline justify-between gap-3">
            <dt>
              {r.who} <span className="text-muted">· {r.what}</span>
            </dt>
            <dd className="flex items-baseline gap-2">
              <span className="font-mono text-xs text-muted">{r.root ? short(r.root, 6) : "—"}</span>
              <span className={`h-1.5 w-1.5 rounded-full ${r.root && agrees ? "bg-good" : "bg-btc"}`} title={agrees ? "up to date" : "behind"} />
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
