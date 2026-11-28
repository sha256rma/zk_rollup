export type Transfer = { from: string; to: string; amount: number };
export type Account = { name: string; balance: number };
export type State = { accounts: Account[] };

export type ProveReport = {
  ok: boolean;
  reason?: string;
  image_id: string;
  state_before: State;
  state_after?: State;
  txs: Transfer[];
  old_root: string;
  new_root?: string;
  num_txs?: number;
  proof_bytes?: number;
  seconds?: number;
  cycles?: number;
  kind?: string;
};

export type PostReport = {
  batch: number;
  txids: string[];
  block_hash: string;
  height: number;
  proof_bytes: number;
  chunks: number;
};

export type VerifiedBatch = {
  batch: number;
  height: number;
  txid: string;
  chunks: number;
  root_before: string;
  claimed_old_root?: string;
  claimed_new_root?: string;
  tampered?: boolean;
  forged_new_root?: string;
  proof_valid?: boolean;
  links?: boolean;
  accepted?: boolean;
  num_txs?: number;
  root_after?: string;
  error?: string;
};

export type VerifyReport = {
  genesis_root: string;
  tip: number;
  image_id?: string;
  batches: VerifiedBatch[];
  final_root: string;
  tampered?: boolean;
};

export type PostedBatch = {
  n: number;
  replay: boolean;
  txs: Transfer[];
  old_root: string;
  new_root: string;
  post: PostReport;
};

export type RootPart = { name: string; balance: number; nameHex: string; sepHex: string; balanceHex: string };

export type CircuitInfo = {
  source: string[];
  elfPath: string;
  asmPath: string;
  elfBytes: number;
  builtAt: string;
  asmLines: number;
  mainExcerpt: string;
  imageId: string | null;
};

export type ProofInfo = {
  total_bytes: number;
  kind: string;
  seal_hex: string;
  seal_bytes: number;
  image_id: string;
  image_id_matches: boolean;
  exit_code: string;
  journal_hex: string;
  journal_bytes: number;
  journal: { old_root: string; new_root: string; num_txs: number };
  local: { proof: string; report: string };
};

export type Status = {
  bitcoin: { ok: boolean; chain?: string; height?: number; error?: string };
  rollup: { ok: boolean };
  rootDir: string;
  busy: string | null;
  outOfSync: boolean;
  genesis: { state: State; root: string; parts: RootPart[] };
  proven: { state: State; root: string; parts: RootPart[] };
  pending: { txs: Transfer[]; state: State; root: string; parts: RootPart[] };
  unposted: ProveReport[];
  posted: PostedBatch[];
  latestProof: ProveReport | null;
  lastVerify: VerifyReport | null;
  defaults: { batch: Transfer[]; evil: Transfer[] };
};

type Part = { hex: string; label?: string; value?: number };
export type TxView = {
  height: number | null;
  txid: string;
  size: number;
  vsize: number;
  weight: number;
  blockhash?: string;
  confirmations: number;
  vin: number;
  vout: {
    n: number;
    value: number;
    type: string;
    scriptHex: string;
    address?: string;
    role: "rollup-data" | "change";
    note: string;
    decoded?: {
      dataBytes: number;
      parts: { opcode: Part; push: Part };
      envelope: null | { magic: Part; batch: Part; chunk: Part; total: Part; proof: { bytes: number; headHex: string } };
    } | null;
  }[];
};
