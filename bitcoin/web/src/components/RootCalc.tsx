import type { State } from "../types";

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** The bytes for one account, exactly as core/src/lib.rs State::root() hashes them. */
function parts(state: State) {
  return state.accounts.map((a) => {
    const bal = new DataView(new ArrayBuffer(8));
    bal.setBigUint64(0, BigInt(a.balance), true);
    return { ...a, nameHex: toHex(new TextEncoder().encode(a.name)), balanceHex: toHex(new Uint8Array(bal.buffer)) };
  });
}

/** How a state root is computed: every account's bytes, in order, through SHA-256. */
export function RootCalc({ title, state, root }: { title: string; state: State; root: string }) {
  return (
    <div className="grid min-w-0 gap-1.5">
      <h4 className="text-xs font-medium uppercase tracking-wide text-muted">{title}</h4>
      <div className="grid gap-0.5 font-mono text-[11px]">
        {parts(state).map((p) => (
          <div key={p.name} className="flex flex-wrap gap-x-2">
            <span className="w-20 shrink-0 text-muted">{p.name} {p.balance}</span>
            <span className="break-all"><span className="text-proof">{p.nameHex}</span> 00 <span className="text-btc">{p.balanceHex}</span></span>
          </div>
        ))}
      </div>
      <p className="break-all font-mono text-[11px]">→ SHA-256 = <span className="font-semibold">0x{root}</span></p>
    </div>
  );
}
