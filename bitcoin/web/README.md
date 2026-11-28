# Bitcoin rollup visualizer

A web front end for the same demo `../demo.sh` runs. The backend doesn't reimplement any
rollup logic. It runs the real Rust prover, poster and verifier in the `zk-rollup`
container, reads their JSON reports (`REPORT=<path>`), and reads Bitcoin over RPC.

```
browser (React, :5173) ──/api──► Node/Express (:8787) ──docker exec──► zk-rollup: prove / post / verify
                                          └──────── JSON-RPC ────────► zk-bitcoind (regtest, :18443)
```

## Run

```bash
cd ..   && docker compose up -d          # Bitcoin node + rollup toolbox (must already be built)
cd web  && npm install && npm run dev    # API on :8787, UI on http://localhost:5173
```

## API

| Method | Path | Does |
|---|---|---|
| GET  | `/api/status` | Bitcoin height, live L2 state + root, latest proven root, proofs waiting, proofs posted |
| POST | `/api/reset` | Step 0: fresh regtest chain, rollup back to genesis |
| POST | `/api/l2/tx` `{from,to,amount}` or `{txs}` | Step 2: send L2 transfers. The sequencer applies them live (rejects overdrafts). |
| POST | `/api/l2/clear` | Drop pending L2 transfers |
| POST | `/api/prove` | Step 3: prove every pending transfer as one batch (Groth16, ~2 min, cached per state+batch). 422 if the circuit rejects it. |
| POST | `/api/cheat` `{txs}` | Step 3b: run a rule-breaking batch through the circuit. Never posted. |
| POST | `/api/post` | Step 4: post the oldest waiting proof to Bitcoin |
| POST | `/api/verify` `{tamper}` | Steps 5/6: sync Bitcoin from block 1 and verify every proof, optionally with a forged result |
| POST | `/api/replay` | Step 7: re-post the previous proof as the next batch (a stale proof) |
| GET  | `/api/tx/:txid` | Raw L1 tx with outputs labelled (change vs. rollup data) and the OP_RETURN bytes decoded |

Nothing here talks to any chain except the local Bitcoin regtest node.

Session state, proofs and reports live in `../proofs/web/`.

## Files

```
server/index.ts              the whole API
src/App.tsx                  layout, walkthrough, step actions
src/steps.ts                 step text: plain explanation + Ethereum vs Bitcoin
src/components/Pipeline.tsx  [L2 batch] → [circuit] → [Bitcoin block] → [verifier], shows where it breaks
src/components/TxInspector.tsx   byte-level view of the Bitcoin tx
src/components/StateViews.tsx    prover's private view vs verifier's public view
src/components/CompareCards.tsx  "Instead of Ethereum's X…" cards
```
