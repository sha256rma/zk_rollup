//! THE VERIFIER (a rollup full node)
//!
//! usage: verify [--tamper]
//! Syncs Bitcoin from block 1, pulls every rollup proof out of OP_RETURN outputs,
//! verifies it, and only then accepts the new state root. It never sees balances.
//! --tamper: pretend an attacker edited the claimed new root of the latest batch.

use anyhow::{bail, Result};
use host::*;
use methods::ROLLUP_CIRCUIT_ID;
use risc0_zkvm::Receipt;
use rollup_core::{hex, Account, Journal, State};
use serde_json::{json, Value};
use std::collections::BTreeMap;

fn main() -> Result<()> {
    let tamper = std::env::args().any(|a| a == "--tamper");
    let node = Bitcoin::new(None);

    // The only thing the verifier trusts up front: the genesis root and the circuit's ID.
    let genesis = load_state(GENESIS)?.root();
    let mut root = genesis;
    header("VERIFIER: syncing Bitcoin");
    println!("  trusted genesis root : {}", short(&root));

    let tip = node.call("getblockcount", json!([]))?.as_u64().unwrap_or(0);
    let mut batches: BTreeMap<u32, Vec<Chunk>> = BTreeMap::new();
    for height in 1..=tip {
        let hash = node.call("getblockhash", json!([height]))?;
        let block = node.call("getblock", json!([hash, 2]))?;
        for tx in block["tx"].as_array().into_iter().flatten() {
            for out in tx["vout"].as_array().into_iter().flatten() {
                let script = out["scriptPubKey"]["hex"].as_str().unwrap_or("");
                let Some((batch, idx, total, data)) =
                    op_return_data(script).and_then(|d| parse_envelope(&d))
                else {
                    continue;
                };
                // Anyone can post bytes to Bitcoin: ignore malformed envelopes and duplicate chunks.
                if total == 0 || idx >= total {
                    continue;
                }
                let txid = tx["txid"].as_str().unwrap_or("").to_string();
                let entry = batches.entry(batch).or_default();
                if entry.iter().any(|c| c.idx == idx) {
                    continue;
                }
                entry.push(Chunk { batch, idx, total, data, txid, height });
            }
        }
    }
    println!("  scanned {tip} blocks, found {} rollup batch(es)", batches.len());
    if batches.is_empty() {
        report(&json!({"genesis_root": hex(&genesis), "tip": tip, "batches": [], "final_root": hex(&root)}));
        bail!("no rollup proofs on chain yet");
    }

    let last = *batches.keys().last().unwrap();
    let mut results: Vec<Value> = vec![];
    let mut failed = false;
    for (batch, mut chunks) in batches {
        chunks.sort_by_key(|c| c.idx);
        header(&format!("VERIFIER: batch #{batch}"));
        println!(
            "  found in block #{} (tx {}…), {} chunk(s)",
            chunks[0].height,
            &chunks[0].txid[..16],
            chunks.len()
        );
        let mut r = json!({
            "batch": batch, "height": chunks[0].height, "txid": chunks[0].txid,
            "chunks": chunks.len(), "root_before": hex(&root),
        });
        if chunks.len() != chunks[0].total as usize || chunks.iter().any(|c| c.total != chunks[0].total) {
            bad("incomplete proof on chain, skipping");
            r["error"] = json!("incomplete proof on chain");
            results.push(r);
            continue;
        }
        let bytes: Vec<u8> = chunks.iter().flat_map(|c| c.data.clone()).collect();
        // Untrusted on-chain bytes: a batch that doesn't decode is skipped, not fatal.
        const MAX_PROOF_BYTES: usize = 1 << 20;
        let decoded = if bytes.len() > MAX_PROOF_BYTES {
            Err(anyhow::anyhow!("proof too large ({} bytes)", bytes.len()))
        } else {
            bincode::deserialize::<Receipt>(&bytes)
                .map_err(anyhow::Error::from)
                .and_then(|rc| rc.journal.decode::<Journal>().map(|j| (rc, j)).map_err(anyhow::Error::from))
        };
        let (mut receipt, claimed) = match decoded {
            Ok(x) => x,
            Err(e) => {
                bad(&format!("batch #{batch} does not decode, skipping: {e}"));
                r["error"] = json!(format!("undecodable proof: {e}"));
                results.push(r);
                continue;
            }
        };
        println!("  claims  : {} → {}", short(&claimed.old_root), short(&claimed.new_root));
        r["claimed_old_root"] = json!(hex(&claimed.old_root));
        r["claimed_new_root"] = json!(hex(&claimed.new_root));

        if tamper && batch == last {
            receipt = forge(receipt, &claimed)?;
            let forged: Journal = receipt.journal.decode()?;
            println!("\x1b[1;35m  [attacker] rewrote new root → {} (mallory: 1,000,000 sats)\x1b[0m", short(&forged.new_root));
            r["tampered"] = json!(true);
            r["forged_new_root"] = json!(hex(&forged.new_root));
        }

        // 1. Is the proof valid for THIS circuit?
        if let Err(e) = receipt.verify(ROLLUP_CIRCUIT_ID) {
            bad("proof INVALID: the claimed result doesn't match what the proof commits to");
            bad(&format!("batch #{batch} rejected, state root stays {}", short(&root)));
            r["proof_valid"] = json!(false);
            r["error"] = json!(e.to_string());
            results.push(r);
            failed = true;
            break;
        }
        ok("proof is valid for the rollup circuit");
        r["proof_valid"] = json!(true);

        // 2. Does it build on the state we already have?
        let j: Journal = receipt.journal.decode()?;
        if j.old_root != root {
            bad("proof starts from a different state root, rejected");
            r["links"] = json!(false);
            results.push(r);
            continue;
        }
        ok(&format!("starts from our current root {}", short(&root)));
        root = j.new_root;
        ok(&format!("accepted {} txs, new state root = {}", j.num_txs, short(&root)));
        r["links"] = json!(true);
        r["accepted"] = json!(true);
        r["num_txs"] = json!(j.num_txs);
        r["root_after"] = json!(hex(&root));
        results.push(r);
    }
    report(&json!({
        "genesis_root": hex(&genesis), "tip": tip, "image_id": image_id_hex(),
        "batches": results, "final_root": hex(&root), "tampered": tamper,
    }));
    if failed {
        std::process::exit(1);
    }
    header("VERIFIER: done");
    println!("  rollup state root: {}", short(&root));
    println!("  (verified without re-running any transfers or seeing any balances)");
    Ok(())
}

fn image_id_hex() -> String {
    let id: Vec<u8> = ROLLUP_CIRCUIT_ID.iter().flat_map(|w| w.to_le_bytes()).collect();
    hex(&id)
}

/// Swap the public output for one that gives mallory a million sats, keeping the original seal.
fn forge(mut receipt: Receipt, real: &Journal) -> Result<Receipt> {
    let fake_state = State {
        accounts: vec![Account { name: "mallory".into(), balance: 1_000_000 }],
    };
    let fake = Journal { new_root: fake_state.root(), ..real.clone() };
    let words = risc0_zkvm::serde::to_vec(&fake)?;
    let bytes: Vec<u8> = words.iter().flat_map(|w| w.to_le_bytes()).collect();
    receipt.journal = risc0_zkvm::Journal::new(bytes);
    Ok(receipt)
}
