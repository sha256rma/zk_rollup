//! INSPECT A PROOF
//!
//! usage: inspect <proof.bin>
//! Unpacks the bytes that get posted to Bitcoin: the Groth16 seal (the actual proof),
//! the claim it proves (which program, how it ended), and the journal (the public output).

use anyhow::Result;
use host::*;
use methods::ROLLUP_CIRCUIT_ID;
use risc0_zkvm::{sha::Digestible, InnerReceipt, Receipt};
use rollup_core::{hex, Journal};
use serde_json::json;

fn main() -> Result<()> {
    let path = std::env::args().nth(1).expect("usage: inspect <proof.bin>");
    let bytes = std::fs::read(&path)?;
    let receipt: Receipt = bincode::deserialize(&bytes)?;

    let (kind, seal) = match &receipt.inner {
        InnerReceipt::Groth16(g) => ("Groth16 SNARK", g.seal.clone()),
        InnerReceipt::Succinct(_) => ("STARK (succinct)", vec![]),
        InnerReceipt::Composite(_) => ("STARK (composite)", vec![]),
        _ => ("other", vec![]),
    };

    let claim = receipt.claim()?;
    let value = claim.as_value()?;
    let image_id = value.pre.digest();
    let journal: Journal = receipt.journal.decode()?;
    let expected_id = risc0_zkvm::sha::Digest::from(ROLLUP_CIRCUIT_ID);

    header(&format!("PROOF FILE: {path} ({} bytes)", bytes.len()));
    println!("  kind        : {kind}");
    println!("  seal        : {} bytes (the proof itself)", seal.len());
    println!("  program     : image ID 0x{}…  (matches our circuit: {})", &hex(image_id.as_bytes())[..16], image_id == expected_id);
    println!("  exit code   : {:?}", value.exit_code);
    println!("  journal     : {} bytes (the public output)", receipt.journal.bytes.len());
    println!("    old root  : 0x{}", hex(&journal.old_root));
    println!("    new root  : 0x{}", hex(&journal.new_root));
    println!("    txs       : {}", journal.num_txs);

    let out = json!({
        "file": path,
        "total_bytes": bytes.len(),
        "kind": kind,
        "seal_hex": hex(&seal),
        "seal_bytes": seal.len(),
        "image_id": hex(image_id.as_bytes()),
        "image_id_matches": image_id == expected_id,
        "exit_code": format!("{:?}", value.exit_code),
        "claim_digest": hex(claim.digest().as_bytes()),
        "journal_hex": hex(&receipt.journal.bytes),
        "journal_bytes": receipt.journal.bytes.len(),
        "journal": { "old_root": hex(&journal.old_root), "new_root": hex(&journal.new_root), "num_txs": journal.num_txs },
    });
    println!("{}", serde_json::to_string(&out)?);
    report(&out);
    Ok(())
}
