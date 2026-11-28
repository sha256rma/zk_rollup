import type { CircuitInfo, PostReport, ProofInfo, ProveReport, Status, Transfer, TxView, VerifyReport } from "./types";

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, body === undefined ? undefined : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  // 422 = the circuit rejected the batch: an expected, displayable outcome.
  if (!res.ok && res.status !== 422) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as T;
}

export const api = {
  status: () => call<Status>("/api/status"),
  reset: () => call<{ ok: boolean }>("/api/reset", {}),
  send: (txs: Transfer[]) => call<{ ok: boolean }>("/api/l2/tx", { txs }),
  clear: () => call<{ ok: boolean }>("/api/l2/clear", {}),
  prove: () => call<{ cached?: boolean; prove: ProveReport; log: string }>("/api/prove", {}),
  cheat: (txs: Transfer[]) => call<{ prove: ProveReport; log: string }>("/api/cheat", { txs }),
  post: () => call<{ post: PostReport; log: string }>("/api/post", {}),
  replay: () => call<{ post: PostReport; replayOf: number; log: string }>("/api/replay", {}),
  verify: (tamper: boolean) => call<{ code: number; report: VerifyReport; log: string }>("/api/verify", { tamper }),
  tx: (txid: string) => call<TxView>(`/api/tx/${txid}`),
  circuit: () => call<CircuitInfo>("/api/circuit"),
  proof: (n?: number) => call<ProofInfo>(`/api/proof${n ? `?n=${n}` : ""}`),
};

export const short = (hex?: string, n = 12) => (hex ? `0x${hex.slice(0, n)}…` : "—");
