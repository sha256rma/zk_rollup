// Exposes ROLLUP_CIRCUIT_ELF (the compiled circuit) and ROLLUP_CIRCUIT_ID
// (its fingerprint, which the verifier pins).
include!(concat!(env!("OUT_DIR"), "/methods.rs"));
