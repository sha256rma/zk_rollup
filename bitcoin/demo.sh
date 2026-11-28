#!/usr/bin/env bash
# ZK rollup on Bitcoin: a 10-minute walkthrough.
#   ./demo.sh            interactive (press Enter between steps)
#   AUTO=1 ./demo.sh     no pauses
#   CACHED=1 ./demo.sh   reuse a proof generated earlier (skips the slow proving step)
#   PROOF=succinct ...   STARK proof instead of Groth16 (bigger, split over several txs)
#   BUILD=1 ./demo.sh    rebuild after editing the Rust code
set -euo pipefail
cd "$(dirname "$0")"

# The prover and verifier run in the zk-rollup container (RISC Zero needs x86 Linux).
rollup() { docker exec -e PROOF="${PROOF:-groth16}" zk-rollup "/target/release/$@"; }
btc() { docker exec zk-bitcoind bitcoin-cli -regtest -rpcuser=demo -rpcpassword=demo "$@"; }
step() { printf '\n\033[1;36m████ %s\033[0m\n' "$1"; }
say() { printf '\033[2m%s\033[0m\n' "$1"; }
pause() { [[ "${AUTO:-}" == 1 ]] || read -rp $'\n\033[2m[enter]\033[0m '; }

docker compose up -d rollup >/dev/null 2>&1
# Rebuilding is slow through Docker's file sharing, so only build when asked or when missing.
if [[ "${BUILD:-}" == 1 ]] || ! docker exec zk-rollup test -x /target/release/verify; then
  docker exec zk-rollup cargo build --release -q
fi

step "0. Start a fresh private Bitcoin network (regtest)"
docker compose rm -sf bitcoind >/dev/null 2>&1 || true
docker compose up -d bitcoind >/dev/null 2>&1
until btc getblockchaininfo >/dev/null 2>&1; do sleep 0.5; done
say "bitcoind is up: chain=$(btc getblockchaininfo | jq -r .chain), height=$(btc getblockcount)"
pause

step "1. THE CIRCUIT: the rules of the rollup, as an ordinary Rust program"
sed -n '/^fn main/,$p' methods/guest/src/main.rs
say "...and the rules it enforces (core/src/lib.rs):"
sed -n '/pub fn apply/,/^    }$/p' core/src/lib.rs | grep -E 'fn apply|return Err|-=|\+=' | sed 's/^ *//; s/^/    /'
pause

step "2. THE PROVER: run 3 transfers off-chain and prove they followed the rules"
if [[ "${CACHED:-}" == 1 && -f proofs/batch1.bin ]]; then
  say "(using proof generated earlier: proofs/batch1.bin)"
else
  rollup prove data/genesis.json data/batch1.json proofs/batch1
fi
pause

step "2b. A CHEATING PROVER: try to make bob send 1000 sats he doesn't have"
rollup prove proofs/batch1.state.json data/evil_batch.json proofs/evil || true
pause

step "3. POST TO BITCOIN: write the proof into a Bitcoin transaction"
rollup post proofs/batch1.bin 1
TXID=$(btc getblock "$(btc getbestblockhash)" 2 | jq -r '.tx[1].txid')
say "The raw Bitcoin tx, as any Bitcoin node sees it:"
btc getrawtransaction "$TXID" true | jq '{txid, size, vout: [.vout[] | {value, type: .scriptPubKey.type, data: (.scriptPubKey.hex[0:60] + "…")}]}'
pause

step "4. THE VERIFIER: a rollup node reads Bitcoin and checks the proof"
rollup verify
pause

step "5. TAMPERING: an attacker edits the proof's claimed result"
rollup verify --tamper || true

step "Done"
say "Circuit = the rules.  Prover = runs them off-chain + makes a proof."
say "Bitcoin = stores and orders the proofs.  Verifier = checks the proof, never re-runs txs."
