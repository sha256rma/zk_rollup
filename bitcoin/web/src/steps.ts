export type StepId = "bitcoin" | "circuit" | "l2" | "prove" | "cheat" | "post" | "verify" | "tamper" | "stale";

export type Step = {
  id: StepId;
  num: string;
  title: string;
  summary: string;
  eth: string;
  btc: string;
};

export const STEPS: Step[] = [
  {
    id: "bitcoin",
    num: "0",
    title: "Start a private Bitcoin network",
    summary: "A real Bitcoin node on a private test network. Same software as mainnet, but blocks are mined on demand.",
    eth: "You'd deploy contracts to L1: a verifier, a slot for the state root, and a bridge.",
    btc: "Nothing to deploy. Bitcoin can't run a verifier; it only needs to accept ordinary transactions.",
  },
  {
    id: "circuit",
    num: "1",
    title: "The circuit: the rules, as Rust",
    summary: "The rollup's rules, written as a normal Rust program. A zkVM runs it and can prove it ran correctly.",
    eth: "You'd write a circuit (circom, or a zkEVM) and put its verifying key in an L1 contract.",
    btc: "You write Rust. Every node remembers the program's fingerprint (image ID) instead of a contract storing it.",
  },
  {
    id: "l2",
    num: "2",
    title: "Users send L2 transfers",
    summary: "Users send transfers to the sequencer, which updates balances instantly. Nothing is proven or on Bitcoin yet.",
    eth: "Same: the sequencer confirms instantly and batches transactions for later.",
    btc: "Same: balances live off-chain, and Bitcoin hasn't seen these transfers.",
  },
  {
    id: "prove",
    num: "3",
    title: "The prover proves the batch",
    summary: "The prover runs the program on all pending transfers and produces one small proof for the whole batch.",
    eth: "Same: a prover off-chain produces a SNARK.",
    btc: "Same math. About 1 KB, however many transfers are in the batch.",
  },
  {
    id: "cheat",
    num: "3b",
    title: "A cheating prover",
    summary: "A prover tries to sneak in a transfer that breaks the rules. The program crashes, so no proof can exist.",
    eth: "Same: an invalid input can't satisfy the circuit, so there's nothing to submit.",
    btc: "Same. Cheating is stopped before Bitcoin is involved at all.",
  },
  {
    id: "post",
    num: "4",
    title: "Post the proof to Bitcoin",
    summary: "The proof goes into an ordinary Bitcoin transaction and gets mined into a block.",
    eth: "The contract would check the proof inside the transaction and reject a bad one.",
    btc: "Bitcoin only stores the bytes and doesn't check them. Its job is to keep them permanently, in one order everyone agrees on.",
  },
  {
    id: "verify",
    num: "5",
    title: "A node verifies from Bitcoin",
    summary: "A rollup node reads Bitcoin, finds the proof, checks it, and accepts the new state root.",
    eth: "Nodes would read the root from the contract, because L1 already checked the proof.",
    btc: "Every node checks the proof itself. Same Bitcoin data in, same root out.",
  },
  {
    id: "tamper",
    num: "6",
    title: "An attacker tampers with the result",
    summary: "An attacker keeps the real proof but changes the claimed result. The check fails, and nodes keep the old root.",
    eth: "verify() would fail and the transaction would revert.",
    btc: "The forged data can sit in a Bitcoin block, but no node accepts it.",
  },
  {
    id: "stale",
    num: "7",
    title: "More transfers: the old proof goes stale",
    summary: "Send more transfers, then try to reuse the old proof: it's rejected because it doesn't continue the history. A new proof for the new transfers is accepted.",
    eth: "A proof whose starting root isn't the stored root would revert.",
    btc: "Bitcoin mines the old proof anyway. Nodes skip it, then accept the new proof that continues from their root.",
  },
];

export const CIRCUIT_SOURCE = `fn main() {
    let mut state: State = env::read();       // private input: every balance
    let txs: Vec<Transfer> = env::read();     // private input: the batch

    state.check().expect("malformed state");  // unique, printable names
    let old_root = state.root();

    for tx in &txs {
        // a broken rule → crash → no proof can exist
        if let Err(e) = state.apply(tx) {
            panic!("invalid transfer: {e}");
        }
    }

    env::commit(&Journal {                    // public output
        old_root,
        new_root: state.root(),
        num_txs: txs.len() as u32,
    });
}`;

/** The rules themselves, from core/src/lib.rs. These checks are the circuit's constraints. */
export const RULES_SOURCE = `impl State {
    /// The rules. If any check fails, the program stops.
    pub fn apply(&mut self, tx: &Transfer) -> Result<(), String> {
        let from = self.index_of(&tx.from)?;      // sender must exist
        let to = self.index_of(&tx.to)?;          // receiver must exist
        if from == to {
            return Err(...);                      // can't send to yourself
        }
        if tx.amount == 0 {
            return Err(...);                      // amount must be positive
        }
        if self.accounts[from].balance < tx.amount {
            return Err(...);                      // must have enough balance
        }
        self.accounts[from].balance -= tx.amount;
        self.accounts[to].balance += tx.amount;
        Ok(())
    }

    /// The state root: one fingerprint of every balance.
    pub fn root(&self) -> [u8; 32] {
        let mut h = Sha256::new();
        for a in &self.accounts {
            h.update(a.name.as_bytes());          // name
            h.update([0u8]);                      // a 00 gap
            h.update(a.balance.to_le_bytes());    // balance, 8 bytes
        }
        h.finalize().into()
    }
    ...
}`;

export const RULES = [
  "sender and receiver must be existing accounts",
  "you can't send to yourself",
  "amount must be positive",
  "sender's balance must be ≥ amount",
];

/** Navigation: the happy path first, then the edge cases. */
export const NAV: { id: StepId; label: string; group: "flow" | "edge" }[] = [
  { id: "bitcoin", label: "Bitcoin", group: "flow" },
  { id: "circuit", label: "Circuit", group: "flow" },
  { id: "l2", label: "Transfers", group: "flow" },
  { id: "prove", label: "Prove", group: "flow" },
  { id: "post", label: "Post", group: "flow" },
  { id: "verify", label: "Verify", group: "flow" },
  { id: "cheat", label: "Cheating prover", group: "edge" },
  { id: "tamper", label: "Tampering", group: "edge" },
  { id: "stale", label: "Stale proof", group: "edge" },
];
