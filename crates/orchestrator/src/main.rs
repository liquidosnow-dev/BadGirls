use orchestrator::gate6_guard::{advance_to_s5_sealed, FsmStage};
use std::env;
use std::path::PathBuf;

fn main() {
    let workspace = env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let verifier_bin = workspace.join("bin/gate6_verifier");
    let pinned_root = env::var("P600_PINNED_MERKLE_ROOT").ok();

    match advance_to_s5_sealed(
        FsmStage::S4McpEgressRouter,
        &verifier_bin,
        &workspace,
        pinned_root.as_deref(),
    ) {
        Ok((stage, att)) => {
            println!(
                "[ORCHESTRATOR] Transitioned to {:?} | nodes={} | edges={} | root={}",
                stage, att.verified_nodes, att.verified_dag_edges, att.merkle_root_sha256
            );
        }
        Err(err) => {
            eprintln!("[ORCHESTRATOR][HALT_AND_ROLLBACK] {}", err);
            std::process::exit(1);
        }
    }
}