import { useCallback, useEffect, useMemo, useState } from "react";
import { api, short } from "./api";
import { BatchEditor } from "./components/BatchEditor";
import { CircuitFlow } from "./components/CircuitFiles";
import { Pipeline, type Stage } from "./components/Pipeline";
import { ProofDetails, ProofSummary } from "./components/ProofAnatomy";
import { ProofBytes } from "./components/ProofBytes";
import { Balances, Roots } from "./components/StateViews";
import { TransferForm } from "./components/TransferForm";
import { TxInspector, TxSummary } from "./components/TxInspector";
import { Button, Card, FileLink, Links, Note, Section } from "./components/ui";
import { Check, VerifyResult } from "./components/VerifyResult";
import { CIRCUIT_SOURCE, NAV, RULES, RULES_SOURCE, STEPS, type StepId } from "./steps";
import type { CircuitInfo, ProofInfo, ProveReport, Status, Transfer, TxView, VerifyReport } from "./types";

type Busy = "reset" | "send" | "prove" | "cheat" | "post" | "replay" | "verify" | "tamper" | null;
/** Which story the pipeline is telling. */
type Focus = "normal" | "cheat" | "tamper";

const DETAILS_KEY = "rollup-demo:details";
function readDetailsPref() {
  if (new URLSearchParams(window.location.search).get("details") === "1") return true;
  try {
    return localStorage.getItem(DETAILS_KEY) === "1";
  } catch {
    return false;
  }
}

export default function App() {
  const [status, setStatus] = useState<Status>();
  const [stepId, setStepId] = useState<StepId>(() => {
    const want = new URLSearchParams(window.location.search).get("step");
    return STEPS.find((s) => s.num === want)?.id ?? "bitcoin";
  });
  const [showDetails, setShowDetails] = useState(readDetailsPref);
  const [cheatTxs, setCheatTxs] = useState<Transfer[]>([]);
  const [lastProve, setLastProve] = useState<{ report: ProveReport; cached?: boolean }>();
  const [cheatRes, setCheatRes] = useState<ProveReport>();
  const [verifyRes, setVerifyRes] = useState<VerifyReport>();
  const [tamperRes, setTamperRes] = useState<VerifyReport>();
  const [tx, setTx] = useState<TxView>();
  const [proofInfo, setProofInfo] = useState<ProofInfo>();
  const [circuit, setCircuit] = useState<CircuitInfo>();
  const [circuitCheck, setCircuitCheck] = useState<"idle" | "checking" | "found" | "missing">("idle");
  const [focus, setFocus] = useState<Focus>("normal");
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string>();
  const [log, setLog] = useState("");

  const refresh = useCallback(async () => {
    const s = await api.status();
    setStatus(s);
    setCheatTxs((t) => (t.length ? t : s.defaults.evil));
    return s;
  }, []);

  useEffect(() => {
    refresh().catch((e) => setError(`Backend not reachable: ${e.message}`));
    api.circuit().then(setCircuit).catch(() => {});
  }, [refresh]);

  // Keep ?step= in the address bar, so a reload or a bookmark opens the same step.
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("step", STEPS.find((s) => s.id === stepId)!.num);
    window.history.replaceState(null, "", url);
  }, [stepId]);

  useEffect(() => {
    try {
      localStorage.setItem(DETAILS_KEY, showDetails ? "1" : "0");
    } catch {}
  }, [showDetails]);

  const latestTxid = status?.posted.at(-1)?.post.txids[0];
  useEffect(() => {
    if (latestTxid) {
      api.tx(latestTxid).then(setTx).catch(() => setTx(undefined));
      api.proof().then(setProofInfo).catch(() => setProofInfo(undefined));
    } else {
      setTx(undefined);
      setProofInfo(undefined);
    }
  }, [latestTxid]);

  async function act(kind: Exclude<Busy, null>, fn: () => Promise<void>) {
    setBusy(kind);
    setError(undefined);
    try {
      await fn();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
      refresh().catch(() => {});
    }
  }

  const verify = async (tamper: boolean) => {
    const r = await api.verify(tamper);
    setLog(r.log);
    tamper ? setTamperRes(r.report) : setVerifyRes(r.report);
  };

  const actions = {
    reset: () =>
      act("reset", async () => {
        await api.reset();
        setLastProve(undefined);
        setCheatRes(undefined);
        setVerifyRes(undefined);
        setTamperRes(undefined);
        setFocus("normal");
        setLog("");
      }),
    send: (txs: Transfer[]) =>
      act("send", async () => {
        setFocus("normal");
        await api.send(txs);
      }),
    clear: () => act("send", async () => void (await api.clear())),
    prove: () =>
      act("prove", async () => {
        setFocus("normal");
        const r = await api.prove();
        setLog(r.log);
        setLastProve({ report: r.prove, cached: r.cached });
      }),
    cheat: () =>
      act("cheat", async () => {
        setFocus("cheat");
        const r = await api.cheat(cheatTxs);
        setLog(r.log);
        setCheatRes(r.prove);
      }),
    post: (thenVerify = false) =>
      act("post", async () => {
        setFocus("normal");
        const r = await api.post();
        setLog(r.log);
        if (thenVerify) await verify(false);
      }),
    replay: () =>
      act("replay", async () => {
        setFocus("normal");
        const r = await api.replay();
        setLog(r.log);
        await verify(false);
      }),
    verify: (tamper: boolean) =>
      act(tamper ? "tamper" : "verify", async () => {
        setFocus(tamper ? "tamper" : "normal");
        await verify(tamper);
      }),
  };

  const checkCircuit = async () => {
    setCircuitCheck("checking");
    try {
      setCircuit(await api.circuit());
      setCircuitCheck("found");
    } catch {
      setCircuitCheck("missing");
    }
  };

  const proveShown = lastProve ?? (status?.latestProof ? { report: status.latestProof } : undefined);
  const verifyShown = verifyRes ?? status?.lastVerify ?? undefined;

  const stages = useMemo<Stage[]>(() => {
    const s: Stage[] = [
      { key: "batch", label: "L2 batch", sub: "no transfers yet", status: "idle" },
      { key: "circuit", label: "Prover", sub: "nothing proven yet", status: "idle" },
      { key: "bitcoin", label: "Bitcoin", sub: "nothing posted yet", status: "idle" },
      { key: "verifier", label: "Verifier", sub: "not verified yet", status: "idle" },
    ];
    if (!status) return s;
    const [batch, circuit, bitcoin, verifier] = s;
    const pending = status.pending.txs.length;

    if (focus === "cheat") {
      batch.status = "ok";
      batch.detail = `${cheatTxs.length} rule-breaking transfer(s)`;
      circuit.status = busy === "cheat" ? "busy" : cheatRes ? (cheatRes.ok ? "ok" : "fail") : "idle";
      circuit.detail = cheatRes && !cheatRes.ok ? "program crashed: no proof" : undefined;
      bitcoin.detail = cheatRes && !cheatRes.ok ? "nothing to post" : undefined;
      return s;
    }

    if (pending > 0) {
      batch.status = "ok";
      batch.detail = `${pending} pending`;
    } else if (status.posted.length || status.unposted.length) {
      batch.status = "ok";
      batch.detail = "all proven";
    }

    if (busy === "prove") {
      circuit.status = "busy";
      circuit.detail = "proving, about 2 min";
    } else if (status.unposted.length) {
      circuit.status = "ok";
      circuit.detail = "proof ready to post";
    } else if (lastProve && !lastProve.report.ok) {
      circuit.status = "fail";
      circuit.detail = "batch rejected";
    } else if (status.posted.length) {
      circuit.status = "ok";
      circuit.detail = `proved up to ${short(status.proven.root, 6)}`;
    }

    const last = status.posted.at(-1);
    if (busy === "post" || busy === "replay") bitcoin.status = "busy";
    else if (last) {
      bitcoin.status = "ok";
      bitcoin.detail = last.replay ? `old proof in block #${last.post.height}` : `block #${last.post.height}`;
    }

    const v = focus === "tamper" ? tamperRes : verifyShown;
    if (busy === "verify" || busy === "tamper") verifier.status = "busy";
    else if (v && v.batches.length) {
      const b = v.batches.at(-1)!;
      verifier.status = b.accepted ? "ok" : "fail";
      verifier.detail = b.accepted ? `accepted ${short(v.final_root, 6)}` : b.tampered ? "result was changed" : b.links === false ? "doesn't continue history" : "rejected";
    }
    return s;
  }, [status, focus, busy, cheatRes, cheatTxs, lastProve, verifyShown, tamperRes]);

  const step = STEPS.find((s) => s.id === stepId)!;
  const navIdx = NAV.findIndex((n) => n.id === stepId);
  const ctx: Ctx = {
    status,
    busy,
    actions,
    cheatTxs,
    setCheatTxs,
    lastProve: proveShown,
    cheatRes,
    verifyRes: verifyShown,
    tamperRes,
    tx,
    proofInfo,
    circuit,
    circuitCheck,
    checkCircuit,
  };

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-bg/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3">
          <span className="text-[15px] font-semibold">ZK Rollup on Bitcoin</span>
          <div className="flex items-center gap-4 text-sm">
            <span className="flex items-center gap-1.5 text-muted">
              <span className={`h-2 w-2 rounded-full ${status?.bitcoin.ok ? "bg-good" : "bg-bad"}`} aria-hidden />
              {status?.bitcoin.ok ? `Bitcoin · block ${status.bitcoin.height}` : "Bitcoin offline"}
            </span>
            <button
              type="button"
              onClick={() => setShowDetails((d) => !d)}
              aria-pressed={showDetails}
              className="rounded-full bg-sunken px-3.5 py-1.5 text-sm font-medium hover:opacity-80"
            >
              {showDetails ? "Hide details" : "Show details"}
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-8 px-5 py-8">
        <nav aria-label="Steps" className="flex flex-wrap items-center gap-x-1 gap-y-2">
          {NAV.map((n, i) => (
            <span key={n.id} className="contents">
              {i > 0 && NAV[i - 1].group !== n.group && <span className="mx-2 h-4 w-px bg-line" aria-hidden />}
              <button
                type="button"
                onClick={() => setStepId(n.id)}
                aria-current={n.id === stepId ? "step" : undefined}
                className={`rounded-full px-3.5 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-proof ${
                  n.id === stepId ? "bg-ink font-medium text-bg" : n.group === "edge" ? "text-muted hover:text-bad" : "text-muted hover:text-ink"
                }`}
              >
                {n.label}
              </button>
            </span>
          ))}
        </nav>

        <Pipeline stages={stages} />

        {error && <div role="alert" className="rounded-xl bg-bad-soft px-4 py-3 text-sm text-bad">{error}</div>}
        {status && !status.bitcoin.ok && <div className="rounded-xl bg-btc-soft px-4 py-3 text-sm">{status.bitcoin.error}</div>}
        {status?.outOfSync && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-btc-soft px-4 py-3 text-sm">
            <span>The Bitcoin chain was reset outside this app (for example by demo.sh).</span>
            <Button onClick={actions.reset} disabled={busy !== null}>Start fresh</Button>
          </div>
        )}

        <div className={`grid items-start gap-6 ${showDetails ? "lg:grid-cols-[minmax(0,1fr)_380px]" : ""}`}>
          <Card className="grid min-w-0 gap-6">
            <header className="grid gap-2">
              <span className="text-xs font-medium uppercase tracking-wide text-muted">
                {NAV[navIdx].group === "edge" ? "Edge case" : `Step ${navIdx + 1} of 6`}
              </span>
              <h1 className="text-3xl font-semibold">{step.title}</h1>
              <p className="max-w-prose text-[17px] leading-relaxed text-muted">{step.summary}</p>
            </header>
            {status && <Main id={stepId} c={ctx} />}
            <footer className="flex justify-between pt-2">
              <button type="button" className="text-sm text-muted hover:text-ink disabled:opacity-0" disabled={navIdx === 0} onClick={() => setStepId(NAV[navIdx - 1].id)}>
                ← {navIdx > 0 ? NAV[navIdx - 1].label : ""}
              </button>
              <button type="button" className="text-sm font-medium text-proof disabled:opacity-0" disabled={navIdx === NAV.length - 1} onClick={() => setStepId(NAV[navIdx + 1].id)}>
                {navIdx < NAV.length - 1 ? NAV[navIdx + 1].label : ""} →
              </button>
            </footer>
          </Card>

          {showDetails && (
            <aside aria-label="Details" className="lg:sticky lg:top-20">
              <Card className="grid gap-5">
                <Details id={stepId} c={ctx} eth={step.eth} btc={step.btc} />
                {status && (
                  <Section title="Rollup state right now">
                    <Roots live={status.pending.root} proven={status.proven.root} accepted={verifyShown?.final_root} />
                    <Balances proven={status.proven.state} live={status.pending.state} />
                  </Section>
                )}
                {log && (
                  <Section title="Last command output">
                    <details>
                      <summary className="cursor-pointer text-sm text-muted">Show raw output</summary>
                      <pre className="mt-2 max-h-72 overflow-auto rounded-xl bg-sunken p-3 font-mono text-[10.5px]">{log}</pre>
                    </details>
                  </Section>
                )}
              </Card>
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}

type Ctx = {
  status?: Status;
  busy: Busy;
  actions: {
    reset: () => void;
    send: (txs: Transfer[]) => void;
    clear: () => void;
    prove: () => void;
    cheat: () => void;
    post: (thenVerify?: boolean) => void;
    replay: () => void;
    verify: (tamper: boolean) => void;
  };
  cheatTxs: Transfer[];
  setCheatTxs: (t: Transfer[]) => void;
  lastProve?: { report: ProveReport; cached?: boolean };
  cheatRes?: ProveReport;
  verifyRes?: VerifyReport;
  tamperRes?: VerifyReport;
  tx?: TxView;
  proofInfo?: ProofInfo;
  circuit?: CircuitInfo;
  circuitCheck: "idle" | "checking" | "found" | "missing";
  checkCircuit: () => void;
};

/** Paths of the files the prover wrote for a proof. */
function proofFiles(r?: ProveReport) {
  const bin = (r as { proof_file?: string } | undefined)?.proof_file;
  if (!bin) return null;
  const base = bin.replace(/\.bin$/, "");
  return { bin, batch: `${base}.batch.json`, state: `${base}.state.json`, report: `${base}.prove.json` };
}

function PendingList({ txs }: { txs: Transfer[] }) {
  if (txs.length === 0) return <p className="text-sm text-muted">No pending transfers.</p>;
  return (
    <ol className="divide-y divide-line text-sm">
      {txs.map((t, i) => (
        <li key={i} className="flex justify-between py-1.5">
          <span>{t.from} → {t.to}</span>
          <span className="tabular text-muted">{t.amount} sats</span>
        </li>
      ))}
    </ol>
  );
}

/** The main card: only what you need to run and explain the step. */
function Main({ id, c }: { id: StepId; c: Ctx }) {
  const { status, busy, actions } = c;
  if (!status) return null;
  const accounts = status.pending.state.accounts;
  const pending = status.pending.txs;
  const root = status.rootDir;
  const files = proofFiles(c.lastProve?.report);

  switch (id) {
    case "bitcoin":
      return (
        <div className="grid gap-3">
          <Button busy={busy === "reset"} disabled={busy !== null} onClick={actions.reset}>Start a fresh Bitcoin chain</Button>
          <Note>Resets the chain to block 0 and the rollup to its starting balances.</Note>
        </div>
      );

    case "circuit":
      return (
        <div className="grid gap-5">
          <div className="grid gap-1.5">
            <h4 className="font-mono text-xs text-muted">methods/guest/src/main.rs · the program the zkVM runs</h4>
            <pre className="overflow-x-auto rounded-xl bg-sunken p-4 font-mono text-[12.5px] leading-relaxed">{CIRCUIT_SOURCE}</pre>
          </div>
          <div className="grid gap-1.5">
            <h4 className="font-mono text-xs text-muted">core/src/lib.rs · the rules: each check here is a constraint</h4>
            <pre className="overflow-x-auto rounded-xl bg-sunken p-4 font-mono text-[12.5px] leading-relaxed">{RULES_SOURCE}</pre>
          </div>
          <div className="grid gap-2">
            <Button tone="plain" busy={c.circuitCheck === "checking"} onClick={c.checkCircuit}>Check the compiled program</Button>
            {c.circuitCheck === "found" && c.circuit && (
              <p className="text-sm text-good">
                ✓ Found rollup-circuit.elf · {(c.circuit.elfBytes / 1024).toFixed(0)} KB of RISC-V · compiled {new Date(c.circuit.builtAt).toLocaleString()}
                {c.circuit.imageId ? ` · image ID ${short(c.circuit.imageId, 8)}` : ""}
              </p>
            )}
            {c.circuitCheck === "missing" && <p className="text-sm text-bad">✘ Not found. Build it with: docker exec zk-rollup cargo build --release</p>}
          </div>
          <Links title="The code and what it compiles to">
            <FileLink rootDir={root} path="methods/guest/src/main.rs" label="main.rs · the program above" />
            <FileLink rootDir={root} path="core/src/lib.rs" label="lib.rs · the transfer rules and the root" />
            <FileLink rootDir={root} path="artifacts/rollup-circuit.elf" label="rollup-circuit.elf · the compiled RISC-V program" />
            <FileLink rootDir={root} path="artifacts/rollup-circuit.asm" label="rollup-circuit.asm · its CPU instructions, readable" />
          </Links>
        </div>
      );

    case "l2":
      return (
        <div className="grid gap-5">
          <TransferForm idPrefix="l2" accounts={accounts} onSend={(t) => actions.send([t])} disabled={busy !== null} />
          <div className="flex flex-wrap gap-2">
            <Button tone="plain" disabled={busy !== null} onClick={() => actions.send(status.defaults.batch)}>Send 3 sample transfers</Button>
            {pending.length > 0 && <Button tone="plain" disabled={busy !== null} onClick={actions.clear}>Clear pending</Button>}
          </div>
          <Balances proven={status.proven.state} live={status.pending.state} />
          {pending.length > 0 && (
            <div className="grid gap-1">
              <h4 className="text-xs font-medium uppercase tracking-wide text-muted">Pending, not proven yet</h4>
              <PendingList txs={pending} />
            </div>
          )}
        </div>
      );

    case "prove":
      return (
        <div className="grid gap-5">
          {pending.length > 0 || busy === "prove" ? (
            <div className="grid gap-3">
              <PendingList txs={pending} />
              <Button busy={busy === "prove"} disabled={busy !== null} onClick={actions.prove}>Generate proof for {pending.length} transfer(s)</Button>
              <Note>Takes about 2 minutes. The same batch from the same state reuses its proof.</Note>
            </div>
          ) : (
            <Note>No pending transfers. Send some in Transfers to start a new batch.</Note>
          )}
          {c.lastProve &&
            (c.lastProve.report.ok ? (
              <>
                <ProofSummary r={c.lastProve.report} cached={c.lastProve.cached} />
                {files && (
                  <Links title="Files from this proof">
                    <FileLink rootDir={root} path={files.batch} label="the batch (private input)" />
                    <FileLink rootDir={root} path={files.state} label="balances after (private)" />
                    <FileLink rootDir={root} path={files.bin} label="the proof (the bytes that get posted)" />
                  </Links>
                )}
              </>
            ) : (
              <p className="rounded-xl bg-bad-soft p-4 text-sm text-bad">The program rejected this batch: {c.lastProve.report.reason?.replace("Guest panicked: ", "")}. No proof exists.</p>
            ))}
        </div>
      );

    case "post":
      return (
        <div className="grid gap-5">
          {status.unposted.length > 0 || busy === "post" ? (
            <Button busy={busy === "post"} disabled={busy !== null} onClick={() => actions.post()}>Post proof to Bitcoin</Button>
          ) : (
            !c.tx && <Note>No proof waiting. Generate one in Prove.</Note>
          )}
          {c.tx && (
            <>
              <TxSummary tx={c.tx} />
              <Links title="On chain and on disk">
                <li className="py-1.5 text-sm">
                  <a href={`/api/tx/${c.tx.txid}/raw`} target="_blank" rel="noreferrer" className="text-proof hover:underline">
                    The transaction, exactly as the Bitcoin node returns it
                  </a>
                </li>
                {c.proofInfo && <FileLink rootDir={root} path={c.proofInfo.local.proof} label="the proof file that was posted" />}
              </Links>
            </>
          )}
        </div>
      );

    case "verify":
    case "tamper": {
      const tamper = id === "tamper";
      const v = tamper ? c.tamperRes : c.verifyRes;
      return (
        <div className="grid gap-5">
          <Button tone={tamper ? "danger" : "primary"} busy={busy === id} disabled={busy !== null || status.posted.length === 0} onClick={() => actions.verify(tamper)}>
            {tamper ? "Tamper with the result, then verify" : "Read Bitcoin and verify"}
          </Button>
          {status.posted.length === 0 && <Note>Nothing on Bitcoin yet. Post a proof first.</Note>}
          {v && <VerifyResult report={v} posted={status.posted} />}
          {!tamper && v && (
            <Links title="On disk">
              <FileLink rootDir={root} path="proofs/web/verify.json" label="the verifier's full report" />
            </Links>
          )}
        </div>
      );
    }

    case "cheat": {
      const r = c.cheatRes;
      return (
        <div className="grid gap-5">
          <BatchEditor accounts={accounts} txs={c.cheatTxs} onChange={c.setCheatTxs} disabled={busy !== null} />
          <Button tone="danger" busy={busy === "cheat"} disabled={busy !== null} onClick={actions.cheat}>Try to prove this batch</Button>
          {r && (
            <ol className={`grid gap-1.5 rounded-xl p-4 ${r.ok ? "bg-good-soft" : "bg-bad-soft"}`}>
              <Check ok={r.ok}>{r.ok ? "This batch follows the rules, so a real proof was made" : r.reason?.replace("Guest panicked: ", "The program crashed: ")}</Check>
              {!r.ok && <Check ok={false}>No proof exists, so there is nothing to post to Bitcoin</Check>}
            </ol>
          )}
        </div>
      );
    }

    case "stale": {
      const hasPosted = status.posted.some((b) => !b.replay);
      const stages: [string, React.ReactNode][] = [
        ["Send more transfers", <TransferForm idPrefix="stale" accounts={accounts} onSend={(t) => actions.send([t])} disabled={busy !== null} />],
        ["Re-post the old proof", <Button tone="danger" busy={busy === "replay"} disabled={busy !== null || !hasPosted} onClick={actions.replay}>Post the old proof again</Button>],
        ["Prove the new transfers", <Button busy={busy === "prove"} disabled={busy !== null || pending.length === 0} onClick={actions.prove}>Generate proof for {pending.length} transfer(s)</Button>],
        ["Post it and verify", <Button busy={busy === "post"} disabled={busy !== null || status.unposted.length === 0} onClick={() => actions.post(true)}>Post new proof and verify</Button>],
      ];
      return (
        <div className="grid gap-5">
          <ol className="grid gap-4">
            {stages.map(([t, el], i) => (
              <li key={t} className="grid gap-2">
                <span className="text-sm font-medium"><span className="mr-2 text-muted tabular">{i + 1}</span>{t}</span>
                <div className="pl-5">{el}</div>
              </li>
            ))}
          </ol>
          {pending.length > 0 && <Note>{pending.length} pending transfer(s) not covered by any proof yet.</Note>}
          {c.verifyRes && <VerifyResult report={c.verifyRes} posted={status.posted} />}
        </div>
      );
    }
  }
}

/** The side panel: explanations and extras for the current step. */
function Details({ id, c, eth, btc }: { id: StepId; c: Ctx; eth: string; btc: string }) {
  const r = c.lastProve?.report;
  const files = proofFiles(r);
  const root = c.status?.rootDir;
  const analogy = (
    <Section title="Ethereum analogy">
      <Note><span className="text-ink">Ethereum:</span> {eth}</Note>
      <Note><span className="text-ink">Here, on Bitcoin:</span> {btc}</Note>
    </Section>
  );

  const extra: Partial<Record<StepId, React.ReactNode>> = {
    bitcoin: (
      <Section title="Why the chain starts at block 101">
        <Note>Every Bitcoin transaction has to spend an existing coin, and new coins can't be spent for 100 blocks. So the app mines 101 blocks to give the prover's wallet a usable coin. Your first proof lands in block 102.</Note>
      </Section>
    ),
    circuit: (
      <>
        <Section title="From Rust to a proof">
          <CircuitFlow info={c.circuit} />
        </Section>
        <Section title="Rules it enforces">
          <ul className="grid gap-1 text-sm">{RULES.map((x) => <li key={x}>· {x}</li>)}</ul>
        </Section>
        <Section title="Public or private?">
          <Note>The program is public, because verifiers must know exactly which rules a proof is about. Only its inputs (balances and transfers) are private.</Note>
        </Section>
        <Section title="Where does it live?">
          <Note>Not on L1 or L2. The code lives in its repo, and every verifier pins its fingerprint, the image ID. On Ethereum that ID would sit in a contract; on Bitcoin it's built into the node software.</Note>
          <Note>RISC Zero's CPU circuit underneath is the same for every program. Changing the rules means recompiling this program (a new image ID), not building a new circuit or a new trusted setup.</Note>
        </Section>
      </>
    ),
    l2: (
      <Section title="Is a transfer settled when you send it?">
        <Note>No. The sequencer shows it instantly (a soft confirmation), but it is final only once it's proven, posted to Bitcoin and verified.</Note>
      </Section>
    ),
    prove: r?.ok ? (
      <Section title="What “Generate proof” did">
        <ProofDetails r={r} />
        {files && (
          <Links title="Reports">
            <FileLink rootDir={root} path={files.report} label="prover report (JSON)" />
          </Links>
        )}
      </Section>
    ) : undefined,
    cheat: (
      <Section title="Doesn't this waste resources?">
        <Note>Barely. The zkVM first just runs the program, and proving starts only if the run finishes. The bad transfer crashes it in a fraction of a second, so the expensive proving never begins.</Note>
        <Note>In a real rollup the sequencer rejects such transfers before batching. If one slips in, the prover drops it and proves the batch again.</Note>
      </Section>
    ),
    post: (
      <>
        {c.tx && (
          <Section title="Reading the transaction">
            <TxInspector tx={c.tx} />
          </Section>
        )}
        {c.proofInfo && (
          <Section title={`Inside the ${c.proofInfo.total_bytes} proof bytes`}>
            <ProofBytes p={c.proofInfo} />
            <Links title="Breakdown">
              <FileLink rootDir={root} path={c.proofInfo.local.report} label="decoded proof (JSON)" />
            </Links>
          </Section>
        )}
      </>
    ),
    verify: (
      <>
      <Section title="Is this final now?">
        <Note>
          Yes, as final as the Bitcoin block it's in. No honest node can refuse a valid proof that continues the history, and every node reading the same blocks gets
          the same root. Undoing it means rewriting Bitcoin, which is why mainnet waits about 6 blocks (an hour).
        </Note>
      </Section>
      <Section title="What this demo leaves out">
        <Note><span className="text-ink">A bridge.</span> Moving real BTC in and out needs a BitVM-style bridge, where anyone can challenge a bad withdrawal on Bitcoin. It is safe if at least one participant is honest.</Note>
        <Note><span className="text-ink">The data.</span> A real rollup also posts its state changes to Bitcoin, so anyone can rebuild balances. This demo posts only the proof.</Note>
        <Note><span className="text-ink">Signatures.</span> A real circuit also checks that each sender signed their transfer.</Note>
      </Section>
      </>
    ),
    tamper: (
      <Section title="Where it breaks">
        <Note>The proof commits to a hash of the program's exact output. Change one byte of the claimed root and that hash no longer matches, so the check fails.</Note>
      </Section>
    ),
    stale: (
      <Section title="Why the old proof is rejected">
        <Note>It's still a valid proof, but it starts from a root the chain has already moved past. Bitcoin mines it anyway; every node skips it and waits for a proof that continues from where they are.</Note>
      </Section>
    ),
  };

  return (
    <>
      {extra[id]}
      {analogy}
    </>
  );
}
