import type { TxView } from "../types";

/** Main view: the four facts that matter about the proof's Bitcoin transaction. */
export function TxSummary({ tx }: { tx: TxView }) {
  const data = tx.vout.find((o) => o.role === "rollup-data");
  const facts = [
    ["Bitcoin block", `#${tx.height ?? "?"}`],
    ["Proof carried", `${data?.decoded?.envelope?.proof.bytes.toLocaleString() ?? "?"} bytes`],
    ["Transaction size", `${tx.size.toLocaleString()} bytes`],
    ["Transaction", `${tx.txid.slice(0, 10)}…`],
  ];
  return (
    <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
      {facts.map(([k, v]) => (
        <div key={k} className="grid gap-0.5">
          <dt className="text-xs text-muted">{k}</dt>
          <dd className="text-lg font-semibold tabular">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Field({ hex, means }: { hex: string; means: string }) {
  return (
    <li className="grid min-w-0 grid-cols-[minmax(0,7rem)_1fr] gap-3 py-1.5">
      <code className="break-all font-mono text-[11px] text-btc">{hex}</code>
      <span className="text-sm">{means}</span>
    </li>
  );
}

/** Details panel: how to read the transaction, output by output. */
export function TxInspector({ tx }: { tx: TxView }) {
  const data = tx.vout.find((o) => o.role === "rollup-data");
  const change = tx.vout.find((o) => o.role === "change");
  const env = data?.decoded?.envelope;

  return (
    <div className="grid gap-4">
      {data && (
        <div className="grid gap-1">
          <h4 className="text-sm font-medium">Output #{data.n}: the rollup data</h4>
          <p className="text-sm text-muted">Holds 0 BTC and can never be spent. It only carries bytes (an OP_RETURN output).</p>
          <ol className="divide-y divide-line">
            <Field hex={data.decoded?.parts.opcode.hex ?? ""} means="“This output is data, not money”" />
            <Field hex={data.decoded?.parts.push.hex ?? ""} means={`“${data.decoded?.dataBytes.toLocaleString()} bytes of data follow”`} />
            {env && (
              <>
                <Field hex={env.magic.hex} means="“ZKRU”, a label so rollup nodes can find it" />
                <Field hex={env.batch.hex} means={`Batch ${env.batch.value}`} />
                <Field hex={`${env.chunk.hex} ${env.total.hex}`} means={`Part ${(env.chunk.value ?? 0) + 1} of ${env.total.value}`} />
                <Field hex={`${env.proof.headHex.slice(0, 14)}…`} means={`The proof file, ${env.proof.bytes.toLocaleString()} bytes`} />
              </>
            )}
          </ol>
        </div>
      )}
      {change && (
        <div className="grid gap-1">
          <h4 className="text-sm font-medium">Output #{change.n}: change, {change.value} BTC</h4>
          <p className="text-sm text-muted">
            The prover's own BTC going back to its own wallet. “Taproot” is just the address type. Not rollup data.
          </p>
        </div>
      )}
    </div>
  );
}
