//! POST TO BITCOIN
//!
//! usage: post <proof.bin> <batch-number>
//! Writes the proof into Bitcoin transactions (OP_RETURN) and mines a block.

use anyhow::Result;
use host::*;
use serde_json::json;

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().collect();
    let proof = std::fs::read(&args[1])?;
    let batch: u32 = args[2].parse()?;

    let node = Bitcoin::new(None);
    let wallet = Bitcoin::new(Some("demo"));
    ensure_wallet(&node, &wallet)?;

    let chunks: Vec<&[u8]> = proof.chunks(CHUNK).collect();
    header(&format!(
        "BITCOIN: posting batch #{batch} ({} bytes in {} tx)",
        proof.len(),
        chunks.len()
    ));

    let mut txids = vec![];
    for (i, data) in chunks.iter().enumerate() {
        let payload = envelope(batch, i as u16, chunks.len() as u16, data);
        let raw = wallet.call(
            "createrawtransaction",
            json!([[], [{"data": rollup_core::hex(&payload)}]]),
        )?;
        let funded = wallet.call("fundrawtransaction", json!([raw]))?;
        let signed = wallet.call("signrawtransactionwithwallet", json!([funded["hex"]]))?;
        let txid = wallet.call("sendrawtransaction", json!([signed["hex"]]))?;
        println!("  tx {}/{}: {}", i + 1, chunks.len(), txid.as_str().unwrap_or(""));
        txids.push(txid);
    }

    let addr = wallet.call("getnewaddress", json!([]))?;
    let blocks = node.call("generatetoaddress", json!([1, addr]))?;
    let hash = blocks[0].as_str().unwrap_or("").to_string();
    let block = node.call("getblock", json!([hash, 1]))?;
    ok(&format!(
        "mined Bitcoin block #{}  ({} txs, {} bytes)",
        block["height"], block["nTx"], block["size"]
    ));
    println!("  block hash: {hash}");
    report(&json!({
        "batch": batch, "txids": txids, "block_hash": hash, "height": block["height"],
        "proof_bytes": proof.len(), "chunks": chunks.len(),
    }));
    Ok(())
}

fn ensure_wallet(node: &Bitcoin, wallet: &Bitcoin) -> Result<()> {
    if node.call("loadwallet", json!(["demo"])).is_err() {
        // Either already loaded or does not exist yet.
        let _ = node.call("createwallet", json!(["demo"]));
    }
    let bal = wallet.call("getbalance", json!([]))?.as_f64().unwrap_or(0.0);
    if bal < 1.0 {
        let addr = wallet.call("getnewaddress", json!([]))?;
        node.call("generatetoaddress", json!([101, addr]))?;
    }
    Ok(())
}
