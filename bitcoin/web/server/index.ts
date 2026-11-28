// Backend for the visualizer. It does not reimplement any rollup logic that matters for
// security: proving, posting and verifying all run through the same Rust binaries as
// demo.sh (inside the zk-rollup container). The only rollup logic here is the
// sequencer's live preview of pending L2 transfers, which is never trusted by anyone.

import express from "express";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../.."); // the bitcoin/ demo folder
const WEB_DIR = "proofs/web"; // relative to ROOT, which is /demo inside the container
mkdirSync(path.join(ROOT, WEB_DIR), { recursive: true });

const RPC_URL = process.env.BITCOIN_RPC ?? "http://127.0.0.1:18443";
const RPC_AUTH = "Basic " + Buffer.from("demo:demo").toString("base64");

type Transfer = { from: string; to: string; amount: number };
type Account = { name: string; balance: number };
type State = { accounts: Account[] };

type Proof = { key: string; prove: any };
type Posted = { n: number; key: string; prove: any; post: any; replay?: boolean };
type Session = {
  provenStatePath: string; // where the latest proof ends, relative to ROOT
  pending: Transfer[]; // L2 transfers accepted by the sequencer, not proven yet
  unposted: Proof[]; // proofs generated but not on Bitcoin yet
  posted: Posted[]; // everything written to Bitcoin, in order
  lastVerify?: any; // latest honest verify report, so a page reload keeps it
};

const SESSION_FILE = path.join(ROOT, WEB_DIR, "session.json");
const freshSession = (): Session => ({ provenStatePath: "data/genesis.json", pending: [], unposted: [], posted: [] });
let session: Session = freshSession();
try {
  const saved = JSON.parse(readFileSync(SESSION_FILE, "utf8"));
  if (saved.provenStatePath && Array.isArray(saved.posted)) session = saved;
} catch {}
const saveSession = () => writeFileSync(SESSION_FILE, JSON.stringify(session, null, 2));

const readJson = <T>(rel: string): T => JSON.parse(readFileSync(path.join(ROOT, rel), "utf8"));
const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");

// ---------- the sequencer's preview (same rules and root as core/src/lib.rs) ----------

function stateRoot(state: State): string {
  const h = createHash("sha256");
  for (const a of state.accounts) {
    const bal = Buffer.alloc(8);
    bal.writeBigUInt64LE(BigInt(a.balance));
    h.update(Buffer.from(a.name, "utf8")).update(Buffer.from([0])).update(bal);
  }
  return h.digest("hex");
}

function apply(state: State, tx: Transfer): State {
  const from = state.accounts.findIndex((a) => a.name === tx.from);
  const to = state.accounts.findIndex((a) => a.name === tx.to);
  if (from < 0) throw new Error(`unknown account '${tx.from}'`);
  if (to < 0) throw new Error(`unknown account '${tx.to}'`);
  if (from === to) throw new Error(`${tx.from} cannot send to themselves`);
  if (tx.amount <= 0) throw new Error("amount must be positive");
  if (state.accounts[from].balance < tx.amount)
    throw new Error(`${tx.from} has ${state.accounts[from].balance} but tried to send ${tx.amount}`);
  const accounts = state.accounts.map((a) => ({ ...a }));
  accounts[from].balance -= tx.amount;
  accounts[to].balance += tx.amount;
  return { accounts };
}

/** The exact bytes that get hashed into the root, account by account. */
function rootParts(state: State) {
  return state.accounts.map((a) => {
    const bal = Buffer.alloc(8);
    bal.writeBigUInt64LE(BigInt(a.balance));
    return { name: a.name, balance: a.balance, nameHex: Buffer.from(a.name, "utf8").toString("hex"), sepHex: "00", balanceHex: bal.toString("hex") };
  });
}

const provenState = () => readJson<State>(session.provenStatePath);
const pendingState = () => session.pending.reduce(apply, provenState());

// ---------- process helpers ----------

const dim = (t: string) => `\x1b[2m${t}\x1b[0m`;

/** Run a command, streaming its output to this server's terminal as well as returning it. */
function run(cmd: string, args: string[], timeoutMs = 15 * 60_000, quiet = false) {
  return new Promise<{ code: number; out: string }>((resolve) => {
    if (!quiet) console.log(`\n\x1b[1;36m$ ${cmd} ${args.join(" ")}\x1b[0m`);
    const child = spawn(cmd, args, { cwd: ROOT });
    let out = "";
    const onData = (d: Buffer) => {
      out += d.toString();
      if (!quiet) process.stdout.write(d);
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, out: stripAnsi(out) });
    });
  });
}

/** Run one of the Rust binaries in the zk-rollup container and read its JSON report. */
async function rollup(bin: "prove" | "post" | "verify" | "inspect", args: string[], reportName: string) {
  const reportRel = `${WEB_DIR}/${reportName}.json`;
  const reportAbs = path.join(ROOT, reportRel);
  writeFileSync(reportAbs, "null");
  const { code, out } = await run("docker", [
    "exec", "-e", `REPORT=/demo/${reportRel}`, "-e", "PROOF=groth16",
    "zk-rollup", `/target/release/${bin}`, ...args,
  ]);
  const report = JSON.parse(readFileSync(reportAbs, "utf8"));
  return { code, log: out, report };
}

async function rpc(method: string, params: unknown[] = []) {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { Authorization: RPC_AUTH, "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "1.0", id: "web", method, params }),
  });
  const body = await res.json();
  if (body.error) throw new Error(`${method}: ${body.error.message}`);
  return body.result;
}

// ---------- Bitcoin tx decoding (for the L1 inspector) ----------

/** Split an OP_RETURN script into its parts, and our "ZKRU" envelope if present. */
function decodeOpReturn(scriptHex: string) {
  const b = Buffer.from(scriptHex, "hex");
  if (b[0] !== 0x6a) return null;
  let len = 0, start = 0, pushOp = "";
  const op = b[1];
  if (op >= 0x01 && op <= 0x4b) [len, start, pushOp] = [op, 2, `push ${op}`];
  else if (op === 0x4c) [len, start, pushOp] = [b[2], 3, "OP_PUSHDATA1"];
  else if (op === 0x4d) [len, start, pushOp] = [b.readUInt16LE(2), 4, "OP_PUSHDATA2"];
  else if (op === 0x4e) [len, start, pushOp] = [b.readUInt32LE(2), 6, "OP_PUSHDATA4"];
  const data = b.subarray(start, start + len);
  const parts = {
    opcode: { hex: "6a", label: "OP_RETURN" },
    push: { hex: b.subarray(1, start).toString("hex"), label: `${pushOp} (${len} bytes follow)` },
  };
  if (data.subarray(0, 4).toString("latin1") !== "ZKRU") return { parts, envelope: null, dataBytes: len };
  return {
    parts,
    dataBytes: len,
    envelope: {
      magic: { hex: data.subarray(0, 4).toString("hex"), label: '"ZKRU" tag' },
      batch: { hex: data.subarray(4, 8).toString("hex"), value: data.readUInt32BE(4) },
      chunk: { hex: data.subarray(8, 10).toString("hex"), value: data.readUInt16BE(8) },
      total: { hex: data.subarray(10, 12).toString("hex"), value: data.readUInt16BE(10) },
      proof: { bytes: len - 12, headHex: data.subarray(12, 44).toString("hex") },
    },
  };
}

async function describeTx(txid: string) {
  const tx = await rpc("getrawtransaction", [txid, 2]);
  const vout = tx.vout.map((o: any) => {
    const type = o.scriptPubKey.type;
    const base = { n: o.n, value: o.value, type, scriptHex: o.scriptPubKey.hex, address: o.scriptPubKey.address };
    if (type === "nulldata") {
      return { ...base, role: "rollup-data", note: "Unspendable output holding the rollup proof bytes.", decoded: decodeOpReturn(o.scriptPubKey.hex) };
    }
    return { ...base, role: "change", note: "Ordinary output: the prover's wallet paying its leftover BTC back to itself. Not rollup data." };
  });
  let height: number | null = null;
  if (tx.blockhash) height = (await rpc("getblockheader", [tx.blockhash])).height;
  return {
    height,
    txid: tx.txid, size: tx.size, vsize: tx.vsize, weight: tx.weight,
    blockhash: tx.blockhash, confirmations: tx.confirmations ?? 0,
    vin: tx.vin.length, vout,
  };
}

// ---------- API ----------

const app = express();

// Local-only API that drives Docker: refuse requests a web page on another site could send.
// Host check blocks DNS rebinding; Origin check and JSON-only POSTs block cross-site form posts.
const LOCAL_HOST = /^(localhost|127\.0\.0\.1)(:\d+)?$/;
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
app.use((req, res, next) => {
  if (!LOCAL_HOST.test(req.headers.host ?? "")) return res.status(403).send("forbidden host");
  const origin = req.headers.origin;
  if (origin && !LOCAL_ORIGIN.test(origin)) return res.status(403).send("forbidden origin");
  if (req.method === "POST" && !req.is("application/json")) return res.status(415).send("JSON only");
  next();
});
app.use(express.json());

// Proving takes minutes, so two browser tabs (or a click during a proof) could interleave.
// Only one action may change the session at a time; a reset bumps `epoch` so a proof that
// was started before the reset is thrown away instead of being saved into the new session.
let busy: string | null = null;
let epoch = 0;
function exclusive(name: string, handler: (req: express.Request, res: express.Response) => Promise<unknown>) {
  return async (req: express.Request, res: express.Response) => {
    if (busy) return res.status(409).json({ error: `Busy: "${busy}" is still running. Wait for it to finish.` });
    busy = name;
    try {
      await handler(req, res);
    } catch (e: any) {
      if (!res.headersSent) res.status(500).json({ error: e.message, log: e.log });
    } finally {
      busy = null;
    }
  };
}

const DEFAULT_BATCH: Transfer[] = readJson("data/batch1.json");
const EVIL_BATCH: Transfer[] = readJson("data/evil_batch.json");

const summarizePosted = (p: Posted) => ({
  n: p.n, replay: !!p.replay, txs: p.prove.txs, old_root: p.prove.old_root, new_root: p.prove.new_root, post: p.post,
});

app.get("/api/status", async (_req, res) => {
  let bitcoin: any;
  try {
    const info = await rpc("getblockchaininfo");
    bitcoin = { ok: true, chain: info.chain, height: info.blocks };
  } catch {
    bitcoin = { ok: false, error: "bitcoind not reachable. Run `docker compose up -d` in bitcoin/." };
  }
  const { code } = await run("docker", ["exec", "zk-rollup", "test", "-x", "/target/release/verify"], 10_000, true);
  // If the chain was reset elsewhere (e.g. demo.sh), the txs this session posted are gone.
  let outOfSync = false;
  const lastPosted = session.posted.at(-1);
  if (bitcoin.ok && lastPosted) {
    try {
      await rpc("getrawtransaction", [lastPosted.post.txids[0], true]);
    } catch {
      outOfSync = true;
    }
  }
  const genesis = readJson<State>("data/genesis.json");
  const proven = provenState();
  const pending = pendingState();
  res.json({
    bitcoin,
    rollup: { ok: code === 0 },
    rootDir: ROOT,
    busy,
    outOfSync,
    genesis: { state: genesis, root: stateRoot(genesis), parts: rootParts(genesis) },
    proven: { state: proven, root: stateRoot(proven), parts: rootParts(proven) },
    pending: { txs: session.pending, state: pending, root: stateRoot(pending), parts: rootParts(pending) },
    unposted: session.unposted.map((u) => u.prove),
    posted: session.posted.map(summarizePosted),
    latestProof: session.unposted.at(-1)?.prove ?? [...session.posted].reverse().find((p) => !p.replay)?.prove ?? null,
    lastVerify: session.lastVerify ?? null,
    defaults: { batch: DEFAULT_BATCH, evil: EVIL_BATCH },
  });
});

/** Step 0: a fresh Bitcoin chain and the genesis rollup state. */
app.post("/api/reset", exclusive("reset", async (_req, res) => {
  await run("docker", ["compose", "rm", "-sf", "bitcoind"]);
  await run("docker", ["compose", "up", "-d", "bitcoind"]);
  for (let i = 0; i < 60; i++) {
    try {
      const info = await rpc("getblockchaininfo");
      epoch++;
      session = freshSession();
      saveSession();
      return res.json({ ok: true, chain: info.chain, height: info.blocks });
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  res.status(500).json({ ok: false, error: "bitcoind did not come back up" });
}));

function toTransfer(t: any): Transfer {
  return { from: String(t?.from), to: String(t?.to), amount: Math.max(0, Math.floor(Number(t?.amount) || 0)) };
}

/** Step 2: a user sends an L2 transfer. The sequencer applies it at once; no proof yet. */
app.post("/api/l2/tx", (req, res) => {
  if (busy === "reset") return res.status(409).json({ error: "Busy: reset is running." });
  const txs: Transfer[] = (Array.isArray(req.body?.txs) ? req.body.txs : [req.body]).map(toTransfer);
  try {
    let s = pendingState();
    for (const tx of txs) s = apply(s, tx);
    session.pending.push(...txs);
    saveSession();
    res.json({ ok: true });
  } catch (e: any) {
    res.status(400).json({ error: `Sequencer rejected it: ${e.message}` });
  }
});

app.post("/api/l2/clear", (_req, res) => {
  session.pending = [];
  saveSession();
  res.json({ ok: true });
});

/** Run the circuit on the latest proven state. Proofs are cached by (state, batch). */
async function prove(txs: Transfer[], tag: string) {
  const state = readFileSync(path.join(ROOT, session.provenStatePath), "utf8");
  const key = createHash("sha256").update(JSON.stringify(JSON.parse(state)) + JSON.stringify(txs)).digest("hex").slice(0, 16);
  const out = `${WEB_DIR}/${key}`;
  const cachedReport = path.join(ROOT, `${out}.prove.json`);
  if (existsSync(cachedReport) && existsSync(path.join(ROOT, `${out}.bin`))) {
    return { key, cached: true, code: 0, log: "(reused a proof generated earlier for this exact state + batch)", report: JSON.parse(readFileSync(cachedReport, "utf8")) };
  }
  writeFileSync(path.join(ROOT, `${out}.batch.json`), JSON.stringify(txs, null, 2));
  const r = await rollup("prove", [session.provenStatePath, `${out}.batch.json`, out], `${key}.${tag}`);
  if (r.report?.ok) writeFileSync(cachedReport, JSON.stringify(r.report, null, 2));
  return { key, cached: false, ...r };
}

/** Step 3: prove every pending L2 transfer as one batch. */
app.post("/api/prove", exclusive("prove", async (_req, res) => {
  if (session.pending.length === 0) return res.status(400).json({ error: "No pending L2 transfers to prove. Add some in step 2." });
  const started = epoch;
  const batch = [...session.pending];
  const p = await prove(batch, "prove");
  if (!p.report) return res.status(500).json({ error: "prover crashed", log: p.log });
  if (!p.report.ok) return res.status(422).json({ prove: p.report, log: p.log });
  if (epoch !== started) return res.status(409).json({ error: "The chain was reset while proving, so this proof was discarded." });
  session.unposted.push({ key: p.key, prove: p.report });
  session.provenStatePath = p.report.state_file;
  // Transfers sent while the proof was running stay pending for the next batch.
  session.pending = session.pending.slice(batch.length);
  saveSession();
  res.json({ cached: p.cached, prove: p.report, log: p.log });
}));

/** Step 3b: a prover tries a batch that breaks the rules. Never posted. */
app.post("/api/cheat", exclusive("cheat", async (req, res) => {
  const txs = (Array.isArray(req.body?.txs) ? req.body.txs : EVIL_BATCH).map(toTransfer);
  const p = await prove(txs, "cheat");
  res.json({ prove: p.report, log: p.log });
}));

async function postProof(proofFile: string) {
  const n = session.posted.length + 1;
  const r = await rollup("post", [proofFile, String(n)], `post-${n}`);
  if (r.code !== 0 || !r.report) throw Object.assign(new Error("posting failed"), { log: r.log });
  return { n, ...r };
}

/** Step 4: write the oldest unposted proof into a Bitcoin transaction. */
app.post("/api/post", exclusive("post", async (_req, res) => {
  const next = session.unposted[0];
  if (!next) return res.status(400).json({ error: "No proof waiting to be posted. Generate one in step 3." });
  try {
    const r = await postProof(next.prove.proof_file);
    session.unposted.shift();
    session.posted.push({ n: r.n, key: next.key, prove: next.prove, post: r.report });
    saveSession();
    res.json({ post: r.report, log: r.log });
  } catch (e: any) {
    res.status(500).json({ error: e.message, log: e.log });
  }
}));

/** Step 7: post the previous proof again, as if it covered the new transfers. */
app.post("/api/replay", exclusive("replay", async (_req, res) => {
  const last = [...session.posted].reverse().find((p) => !p.replay);
  if (!last) return res.status(400).json({ error: "Nothing has been posted yet, so there is no old proof to reuse." });
  try {
    const r = await postProof(last.prove.proof_file);
    session.posted.push({ n: r.n, key: last.key, prove: last.prove, post: r.report, replay: true });
    saveSession();
    res.json({ post: r.report, replayOf: last.n, log: r.log });
  } catch (e: any) {
    res.status(500).json({ error: e.message, log: e.log });
  }
}));

/** Steps 5 and 6: sync Bitcoin and verify every proof, optionally with a forged result. */
app.post("/api/verify", exclusive("verify", async (req, res) => {
  const tamper = Boolean(req.body?.tamper);
  const r = await rollup("verify", tamper ? ["--tamper"] : [], tamper ? "verify-tamper" : "verify");
  if (!tamper && r.report) {
    session.lastVerify = r.report;
    saveSession();
  }
  res.json({ code: r.code, report: r.report, log: r.log });
}));

const GUEST_ELF = "/target/riscv-guest/methods/rollup-circuit/riscv32im-risc0-zkvm-elf/release/rollup-circuit";
const OBJDUMP = "/root/.risc0/toolchains/v2024.1.5-cpp-x86_64-unknown-linux-gnu/riscv32im-linux-x86_64/riscv32-unknown-elf/bin/objdump";

/** Step 1: copy the compiled circuit (a RISC-V program) and its disassembly into bitcoin/artifacts/. */
app.get("/api/circuit", async (_req, res) => {
  mkdirSync(path.join(ROOT, "artifacts"), { recursive: true });
  await run("docker", ["exec", "zk-rollup", "bash", "-c",
    `cp -p ${GUEST_ELF} /demo/artifacts/rollup-circuit.elf && ${OBJDUMP} -d -C ${GUEST_ELF} > /demo/artifacts/rollup-circuit.asm`]);
  const asm = readFileSync(path.join(ROOT, "artifacts/rollup-circuit.asm"), "utf8").split("\n");
  const start = asm.findIndex((l) => l.includes("<rollup_circuit::main>:"));
  const any = session.posted.at(-1)?.prove ?? session.unposted.at(-1)?.prove;
  res.json({
    source: ["methods/guest/src/main.rs", "core/src/lib.rs"],
    elfPath: "artifacts/rollup-circuit.elf",
    asmPath: "artifacts/rollup-circuit.asm",
    elfBytes: readFileSync(path.join(ROOT, "artifacts/rollup-circuit.elf")).length,
    builtAt: statSync(path.join(ROOT, "artifacts/rollup-circuit.elf")).mtime.toISOString(),
    asmLines: asm.length,
    mainExcerpt: start >= 0 ? asm.slice(start, start + 24).join("\n") : "",
    imageId: any?.image_id ?? null,
  });
});

/** Step 4: unpack a posted proof (latest by default) into its parts. */
app.get("/api/proof", async (req, res) => {
  const n = Number(req.query.n) || session.posted.at(-1)?.n;
  const entry = session.posted.find((p) => p.n === n) ?? (session.unposted[0] && { prove: session.unposted[0].prove, key: session.unposted[0].key });
  if (!entry) return res.status(404).json({ error: "No proof yet. Generate one in step 3." });
  const r = await rollup("inspect", [entry.prove.proof_file], `${entry.key}.inspect`);
  if (!r.report) return res.status(500).json({ error: "could not read the proof", log: r.log });
  res.json({ ...r.report, local: { proof: entry.prove.proof_file, report: `${WEB_DIR}/${entry.key}.inspect.json` } });
});

/** Exactly what the Bitcoin node returns for a transaction: the on-chain record, unedited. */
app.get("/api/tx/:txid/raw", async (req, res) => {
  try {
    res.type("application/json").send(JSON.stringify(await rpc("getrawtransaction", [req.params.txid, true]), null, 2));
  } catch (e: any) {
    res.status(404).json({ error: e.message });
  }
});

// Read-only access to the demo's own source, artifacts and proofs, so the UI can link to them.
const SHAREABLE = ["methods/guest/src/", "core/src/", "host/src/", "data/", "artifacts/", "proofs/"];
app.get(/^\/files\/(.+)$/, (req, res) => {
  const rel = path.normalize(String(req.params[0])).replace(/^(\.\.[/\\])+/, "");
  const abs = path.join(ROOT, rel);
  if (!abs.startsWith(ROOT + path.sep) || !SHAREABLE.some((d) => rel.startsWith(d)) || !existsSync(abs)) {
    return res.status(404).type("text/plain").send(`Not available: ${rel}`);
  }
  const binary = /\.(bin|elf)$/.test(rel);
  if (binary) {
    // Show binary files as hex, 32 bytes per line, so they can be read in a browser tab.
    const buf = readFileSync(abs);
    const lines = [];
    for (let i = 0; i < buf.length; i += 32) lines.push(`${i.toString(16).padStart(6, "0")}  ${buf.subarray(i, i + 32).toString("hex")}`);
    return res.type("text/plain").send(`${rel}: ${buf.length} bytes (shown as hex)\n\n${lines.join("\n")}`);
  }
  res.type("text/plain").send(readFileSync(abs, "utf8"));
});

/** The raw L1 view of a transaction, with each output labelled. */
app.get("/api/tx/:txid", async (req, res) => {
  try {
    res.json(await describeTx(req.params.txid));
  } catch (e: any) {
    res.status(404).json({ error: e.message });
  }
});

const PORT = Number(process.env.PORT ?? 8787);
app.listen(PORT, "127.0.0.1", () => console.log(`api listening on http://localhost:${PORT}  (demo root: ${ROOT})`));
