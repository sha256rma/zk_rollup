//! The rollup's data types and rules, shared by the circuit (guest) and the host.
#![no_std]
extern crate alloc;

use alloc::{format, string::String, vec::Vec};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Account {
    pub name: String,
    pub balance: u64,
}

/// Every balance on the rollup. Bitcoin never sees this, only its 32-byte root.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct State {
    pub accounts: Vec<Account>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Transfer {
    pub from: String,
    pub to: String,
    pub amount: u64,
}

/// The public output of the circuit. This is all the verifier ever learns.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Journal {
    pub old_root: [u8; 32],
    pub new_root: [u8; 32],
    pub num_txs: u32,
}

impl State {
    /// Account names must be non-empty, printable (no NUL or control bytes) and unique.
    /// This makes the root's encoding (name, 0x00, 8-byte balance, ...) injective: without it a
    /// prover could re-split the same bytes into different accounts with the same root.
    pub fn check(&self) -> Result<(), String> {
        for (i, a) in self.accounts.iter().enumerate() {
            if a.name.is_empty() || a.name.bytes().any(|b| b < 0x20 || b == 0x7f) {
                return Err(format!("account {i} has an empty or non-printable name"));
            }
            if self.accounts[..i].iter().any(|b| b.name == a.name) {
                return Err(format!("duplicate account '{}'", a.name));
            }
        }
        Ok(())
    }

    /// A fingerprint of the whole state: change one balance and the root changes.
    /// Only meaningful for a state that passes `check()`.
    pub fn root(&self) -> [u8; 32] {
        let mut h = Sha256::new();
        for a in &self.accounts {
            h.update(a.name.as_bytes());
            h.update([0u8]);
            h.update(a.balance.to_le_bytes());
        }
        h.finalize().into()
    }

    fn index_of(&self, name: &str) -> Result<usize, String> {
        self.accounts
            .iter()
            .position(|a| a.name == name)
            .ok_or_else(|| format!("unknown account '{name}'"))
    }

    /// The rollup's rules. If any of these fail, no proof can be produced.
    pub fn apply(&mut self, tx: &Transfer) -> Result<(), String> {
        let from = self.index_of(&tx.from)?;
        let to = self.index_of(&tx.to)?;
        if from == to {
            return Err(format!("{} cannot send to themselves", tx.from));
        }
        if tx.amount == 0 {
            return Err(String::from("amount must be positive"));
        }
        if self.accounts[from].balance < tx.amount {
            return Err(format!(
                "{} has {} but tried to send {}",
                tx.from, self.accounts[from].balance, tx.amount
            ));
        }
        self.accounts[from].balance -= tx.amount;
        self.accounts[to].balance += tx.amount;
        Ok(())
    }
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
