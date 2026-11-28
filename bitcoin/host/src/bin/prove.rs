//! THE PROVER (the rollup's sequencer/prover, off-chain)
//!
//! usage: prove <state.json> <batch.json> <out-prefix>
//! Runs the circuit on private inputs and writes <out>.bin (the proof) and
//! <out>.state.json (the new private state, which the prover keeps).

use anyhow::Result;
use host::*;
use methods::{ROLLUP_CIRCUIT_ELF, ROLLUP_CIRCUIT_ID};
use risc0_zkvm::{default_prover, ExecutorEnv, ProverOpts};
use rollup_core::{hex, Journal, Transfer};
use serde_json::json;
use std::time::Instant;

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().collect();
    let (state_path, batch_path, out) = (&args[1], &args[2], &args[3]);

    let state = load_state(state_path)?;
    let txs: Vec<Transfer> = serde_json::from_str(&std::fs::read_to_string(batch_path)?)?;

    header("PROVER: private inputs (never leave this machine)");
    println!("  State before:");
    print_state(&state);
    println!("  Batch of transfers:");
    for t in &txs {
        println!("      {} → {}  {} sats", t.from, t.to, t.amount);
    }

    let kind = std::env::var("PROOF").unwrap_or_else(|_| "groth16".into());
    let opts = match kind.as_str() {
        "succinct" => ProverOpts::succinct(),
        "composite" => ProverOpts::default(),
        _ => ProverOpts::groth16(),
    };

    header(&format!("PROVER: running circuit + generating {kind} proof"));
    println!("  circuit image ID: {}", short_id());
    let env = ExecutorEnv::builder().write(&state)?.write(&txs)?.build()?;
    let t = Instant::now();
    let info = match default_prover().prove_with_opts(env, ROLLUP_CIRCUIT_ELF, &opts) {
        Ok(info) => info,
        Err(e) if e.to_string().contains("invalid transfer") => {
            let reason = first_line(&e.to_string());
            bad("the circuit rejected this batch, so NO proof exists");
            println!("    reason: {reason}");
            report(&json!({
                "ok": false, "reason": reason, "image_id": image_id_hex(),
                "state_before": state, "txs": txs, "old_root": hex(&state.root()),
            }));
            std::process::exit(1);
        }
        Err(e) => return Err(e),
    };
    let receipt = info.receipt;
    let journal: Journal = receipt.journal.decode()?;

    let mut new_state = state.clone();
    for tx in &txs {
        new_state.apply(tx).expect("circuit accepted it");
    }
    let bytes = bincode::serialize(&receipt)?;
    std::fs::write(format!("{out}.bin"), &bytes)?;
    std::fs::write(format!("{out}.state.json"), serde_json::to_string_pretty(&new_state)?)?;

    ok(&format!(
        "proof generated in {:.1}s ({} zkVM cycles)",
        t.elapsed().as_secs_f64(),
        info.stats.total_cycles
    ));
    println!("  State after (still private):");
    print_state(&new_state);
    header("PROVER: public output (what goes on Bitcoin)");
    println!("  old root : {}", short(&journal.old_root));
    println!("  new root : {}", short(&journal.new_root));
    println!("  txs      : {}", journal.num_txs);
    println!("  proof    : {} bytes  →  {out}.bin", bytes.len());
    report(&json!({
        "ok": true, "kind": kind, "image_id": image_id_hex(),
        "seconds": t.elapsed().as_secs_f64(), "cycles": info.stats.total_cycles,
        "state_before": state, "state_after": new_state, "txs": txs,
        "old_root": hex(&journal.old_root), "new_root": hex(&journal.new_root),
        "num_txs": journal.num_txs, "proof_bytes": bytes.len(),
        "proof_file": format!("{out}.bin"), "state_file": format!("{out}.state.json"),
    }));
    Ok(())
}

fn image_id_hex() -> String {
    let id: Vec<u8> = ROLLUP_CIRCUIT_ID.iter().flat_map(|w| w.to_le_bytes()).collect();
    hex(&id)
}

fn short_id() -> String {
    format!("0x{}…", &image_id_hex()[..16])
}

fn first_line(s: &str) -> String {
    s.lines()
        .find(|l| l.contains("invalid transfer"))
        .unwrap_or_else(|| s.lines().next().unwrap_or(""))
        .trim()
        .to_string()
}
