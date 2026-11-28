# ZK rollup on Bitcoin: a 10-minute demo

Live demo from the talk "Exploring ZKPs in Bitcoin" at the Bitshala BOSS Summit on 28 October 2026 ([announcement](https://x.com/bitshala_org/status/2115351192989782522)). The session covered how zero-knowledge proofs can fit into Bitcoin, what it would take to verify them with Bitcoin's existing scripting, BitVM's optimistic off-chain verification, and client-side validation.

The Bitcoin version of the Ethereum tutorial in `../`, showing the general pattern every
ZK rollup on Bitcoin follows. The **circuit** is a Rust program run inside the
**RISC Zero zkVM**, the proof is written into a **Bitcoin transaction**, and a
**rollup node** reads it back from Bitcoin and verifies it. Everything runs on a local
Bitcoin regtest node; no other chain is involved.

```
users ──► PROVER (runs CIRCUIT) ──► BITCOIN block (proof in OP_RETURN) ──► VERIFIER
          sees all balances                                                 sees 2 roots + proof
```

| | Ethereum demo (`../`) | This demo |
|---|---|---|
| Circuit | `circuit.circom` | `methods/guest/src/main.rs` (Rust) |
| Prover | `zkutil prove` | `target/release/prove` (Groth16 via RISC Zero) |
| Proof goes to | a contract | an `OP_RETURN` output in a Bitcoin tx |
| Verifier | `Verifier.sol`, on-chain | `target/release/verify`, a node reading Bitcoin |

**Why there's no verifier contract:** Bitcoin Script can't verify a SNARK. Bitcoin's job is
to store the proofs and order them. Rollup nodes do the verifying. (Moving real BTC in and out
needs a bridge. Bitcoin rollups use BitVM-style bridges, where a bad proof can be challenged
on Bitcoin itself. That part is out of scope here.)

## Files

```
core/src/lib.rs            account state, the transfer rules, state root (shared)
methods/guest/src/main.rs  THE CIRCUIT: runs inside the zkVM
host/src/bin/prove.rs      THE PROVER: runs the circuit, writes proofs/batch1.bin
host/src/bin/post.rs       writes the proof into Bitcoin tx(s) and mines a block
host/src/bin/verify.rs     THE VERIFIER: syncs Bitcoin, extracts + checks proofs
data/genesis.json          alice 100, bob 50, carol 25
data/batch1.json           3 valid transfers
data/evil_batch.json       bob tries to send 1000 sats he doesn't have
docker-compose.yml         Bitcoin Core 30 on regtest (a private Bitcoin network)
slides/index.html          one-page diagram to open the talk
demo.sh                    runs the whole demo with pauses
```

## Setup (once)

Needs Docker running. Nothing else is installed on your Mac: RISC Zero's toolchain
doesn't support Intel Macs, so the circuit, prover and verifier build and run in the
`zk-rollup` container (x86 Linux + rzup, see `Dockerfile`). Groth16 compression runs in
RISC Zero's own sibling container via the mounted Docker socket.

```bash
docker compose up -d --build               # Bitcoin node + rollup toolbox (image is ~10 GB)
docker exec zk-rollup cargo build --release   # first build is very slow (over an hour)
AUTO=1 ./demo.sh                           # dry run, ~5 min, generates proofs/batch1.bin
```

On the day, run `CACHED=1 ./demo.sh`. It reuses the proof from the dry run, so every step
is instant. Without `CACHED=1` the proof is generated live (~2 min: the STARK proof, then
Groth16 compression to ~1 KB). After editing any Rust, run `BUILD=1 ./demo.sh` once.

## Talk track (~10 min)

**0:00 Slide (1 min).** "A rollup moves transactions off Bitcoin. Bitcoin can't check
them all, and it can't run a verifier contract. So we send it a *proof* instead. Three
pieces: the **circuit** is the rules, the **prover** runs them and makes a proof, and the
**verifier** checks the proof. Bitcoin sits in the middle as the place the proofs are stored and ordered."

**1:00 Step 0, Bitcoin.** "A real Bitcoin Core node, running a private test network."

**1:30 Step 1, the circuit (2 min).** "In the Ethereum demo the circuit was circom. Here
it's a plain Rust program, run in a zkVM. It reads the balances and transfers
(private), applies each transfer, and *panics* if anyone overspends. At the end it
publishes only two things: the state root before and after."

**3:30 Step 2, the prover (2 min).** "The prover sees everything: balances, transfers.
It runs the program inside the zkVM and gets a receipt: a proof that *this exact program*
produced *this output*. Then it compresses that to a small Groth16 proof that fits in a
Bitcoin transaction. The whole thing is about 1 KB, no matter how many transfers are in the batch."

**5:00 Step 2b, cheating prover (1 min).** "What if the prover tries to give bob money
he doesn't have? The program panics, so there's nothing to prove. You can't make a valid
proof of a false statement."

**6:00 Step 3, post to Bitcoin (1.5 min).** "The proof goes into an ordinary Bitcoin
transaction's OP_RETURN output and gets mined. To Bitcoin these are just bytes. Larger designs
put the data in taproot witness data instead of OP_RETURN, but the idea is the same."

**7:30 Step 4, the verifier (1.5 min).** "A rollup node scans Bitcoin, finds the proof,
and checks it against the circuit's image ID, its fingerprint. It confirms the proof starts
from the root it already trusts, and accepts the new root. It never re-ran a transfer
and never saw a balance."

**9:00 Step 5, tampering (1 min).** "An attacker rewrites the claimed result so mallory
has a million sats. The proof no longer matches, so the node rejects it."

**Wrap.** "Circuit = rules. Prover = runs them and proves it. Bitcoin = stores and orders
the proofs. Verifier = checks in milliseconds. That's a ZK rollup on Bitcoin."

## Simplifications vs. a production rollup

- No signatures or nonces on transfers (the Ethereum demo adds EdDSA in part 2).
- State root is a hash of all accounts, not a Merkle tree.
- Proofs go in `OP_RETURN` instead of taproot witness data, and there's no BitVM bridge.
- A production rollup also proves it read Bitcoin correctly (deposits, previous proofs). We skip that.
- A production rollup posts state changes (data availability), not just the proof.
- Anyone can post envelopes to Bitcoin. The verifier ignores malformed and duplicate chunks and skips proofs that
  don't decode, but it takes the first chunk it sees for each index, so a spammer could squat a batch number.
  A production rollup authenticates the poster (a sequencer signature) or commits to the proof's hash in the envelope.

## Where this goes next: proofs of AI inference on Bitcoin

The same pattern (a program, a proof that it ran on private inputs, a small proof that
fits in a Bitcoin transaction, and a node that checks it without seeing the inputs) is
what AI agents in the Bitcoin ecosystem need for the models they pay for: proof that the
claimed model produced the answer, without revealing the agent's prompt. That is the
subject of my follow-on open research work: measuring today's proof systems for model
inference (full ZK proofs, sumcheck provers, commit-and-spot-check schemes) on the models
agents run, and linking the ones that work to ecash and Lightning payments.

## License

MIT, see `LICENSE`.
