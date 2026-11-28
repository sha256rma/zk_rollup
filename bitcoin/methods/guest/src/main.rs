// THE CIRCUIT
//
// This program runs inside the RISC Zero zkVM. Running it produces a proof that
// says: "this exact program ran on some private inputs and output this journal".
//
// Private inputs: the full state and the batch of transfers.
// Public output:  old state root -> new state root.

use risc0_zkvm::guest::env;
use rollup_core::{Journal, State, Transfer};

fn main() {
    let mut state: State = env::read();
    let txs: Vec<Transfer> = env::read();

    // The state is a private input from the prover, so check it before hashing it:
    // with a malformed state, different account lists could share one root.
    if let Err(e) = state.check() {
        panic!("malformed state: {e}");
    }
    let old_root = state.root();

    for tx in &txs {
        // An invalid transfer panics, and a panicking program cannot be proven.
        if let Err(e) = state.apply(tx) {
            panic!("invalid transfer: {e}");
        }
    }

    env::commit(&Journal {
        old_root,
        new_root: state.root(),
        num_txs: txs.len() as u32,
    });
}
