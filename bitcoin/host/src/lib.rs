//! Shared helpers: terminal styling, a tiny Bitcoin RPC client, and the
//! on-chain envelope format for proof chunks.

use anyhow::{anyhow, bail, Context, Result};
use base64::Engine;
use rollup_core::State;
use serde_json::{json, Value};

pub const GENESIS: &str = "data/genesis.json";

pub fn load_state(path: &str) -> Result<State> {
    let s = std::fs::read_to_string(path).with_context(|| format!("reading {path}"))?;
    Ok(serde_json::from_str(&s)?)
}

/// If REPORT=<path> is set, also write a machine-readable result there (used by the web app).
pub fn report(value: &Value) {
    if let Ok(path) = std::env::var("REPORT") {
        let _ = std::fs::write(path, serde_json::to_string_pretty(value).unwrap_or_default());
    }
}

pub fn print_state(state: &State) {
    for a in &state.accounts {
        println!("      {:<8} {:>6} sats", a.name, a.balance);
    }
}

pub fn short(root: &[u8; 32]) -> String {
    format!("0x{}…", &rollup_core::hex(root)[..16])
}

pub fn header(title: &str) {
    println!("\n\x1b[1;33m━━ {title} ━━\x1b[0m");
}
pub fn ok(msg: &str) {
    println!("\x1b[1;32m  ✔ {msg}\x1b[0m");
}
pub fn bad(msg: &str) {
    println!("\x1b[1;31m  ✘ {msg}\x1b[0m");
}

// ---------- Bitcoin regtest RPC ----------

pub struct Bitcoin {
    url: String,
    auth: String,
}

impl Bitcoin {
    pub fn new(wallet: Option<&str>) -> Self {
        let base = std::env::var("BITCOIN_RPC").unwrap_or_else(|_| "http://127.0.0.1:18443".into());
        let url = match wallet {
            Some(w) => format!("{base}/wallet/{w}"),
            None => base.to_string(),
        };
        let auth = base64::engine::general_purpose::STANDARD.encode("demo:demo");
        Bitcoin { url, auth: format!("Basic {auth}") }
    }

    pub fn call(&self, method: &str, params: Value) -> Result<Value> {
        let body = json!({"jsonrpc": "1.0", "id": "zk", "method": method, "params": params});
        let resp = ureq::post(&self.url)
            .set("Authorization", &self.auth)
            .send_json(body);
        let v: Value = match resp {
            Ok(r) => r.into_json()?,
            Err(ureq::Error::Status(_, r)) => r.into_json()?,
            Err(e) => bail!("cannot reach bitcoind (is `docker compose up -d` running?): {e}"),
        };
        if !v["error"].is_null() {
            bail!("{method}: {}", v["error"]["message"]);
        }
        Ok(v["result"].clone())
    }
}

// ---------- On-chain envelope ----------
//
// Each Bitcoin tx carries one OP_RETURN output:
//   "ZKRU" | batch (u32) | chunk index (u16) | chunk count (u16) | proof bytes
// Large proofs are split across several txs.

pub const MAGIC: &[u8; 4] = b"ZKRU";
pub const CHUNK: usize = 90_000;

pub fn envelope(batch: u32, idx: u16, total: u16, data: &[u8]) -> Vec<u8> {
    let mut v = MAGIC.to_vec();
    v.extend(batch.to_be_bytes());
    v.extend(idx.to_be_bytes());
    v.extend(total.to_be_bytes());
    v.extend(data);
    v
}

pub struct Chunk {
    pub batch: u32,
    pub idx: u16,
    pub total: u16,
    pub data: Vec<u8>,
    pub txid: String,
    pub height: u64,
}

pub fn parse_envelope(bytes: &[u8]) -> Option<(u32, u16, u16, Vec<u8>)> {
    if bytes.len() < 12 || &bytes[..4] != MAGIC {
        return None;
    }
    let batch = u32::from_be_bytes(bytes[4..8].try_into().ok()?);
    let idx = u16::from_be_bytes(bytes[8..10].try_into().ok()?);
    let total = u16::from_be_bytes(bytes[10..12].try_into().ok()?);
    Some((batch, idx, total, bytes[12..].to_vec()))
}

pub fn from_hex(s: &str) -> Result<Vec<u8>> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).map_err(|e| anyhow!(e)))
        .collect()
}

/// Pull the pushed data out of an OP_RETURN scriptPubKey (hex).
pub fn op_return_data(script_hex: &str) -> Option<Vec<u8>> {
    let s = from_hex(script_hex).ok()?;
    if s.first() != Some(&0x6a) {
        return None;
    }
    let (len, start) = match *s.get(1)? {
        n @ 0x01..=0x4b => (n as usize, 2),
        0x4c => (*s.get(2)? as usize, 3),
        0x4d => (u16::from_le_bytes([*s.get(2)?, *s.get(3)?]) as usize, 4),
        0x4e => (u32::from_le_bytes(s.get(2..6)?.try_into().ok()?) as usize, 6),
        _ => return None,
    };
    s.get(start..start + len).map(|d| d.to_vec())
}
