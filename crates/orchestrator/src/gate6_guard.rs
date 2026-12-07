use std::fmt;
use std::path::{Path, PathBuf};
use std::process::Command;

pub const EXPECTED_NODE_COUNT: usize = 600;
pub const EXPECTED_SCHEMA_VERSION: &str = "1.0.0";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FsmStage {
    S0KernelSubstrate,
    S1MercuryVault,
    S2CryptoAttestation,
    S3MicroVmSandbox,
    S4McpEgressRouter,
    S5SealedCorpus,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Gate6Attestation {
    pub verified_nodes: usize,
    pub verified_dag_edges: usize,
    pub schema_version: String,
    pub schema_sha256: String,
    pub merkle_root_sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Gate6Error {
    VerifierBinaryNotFound(PathBuf),
    ExecutionFailure(String),
    VerificationRejected { exit_code: i32, stderr: String },
    MalformedReport(String),
    NodeCountMismatch { expected: usize, actual: usize },
    SchemaVersionDrift { expected: String, actual: String },
    MerkleRootMismatch { expected: String, actual: String },
    InvalidTransitionOrigin { current: FsmStage },
}

impl fmt::Display for Gate6Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Gate6Error::VerifierBinaryNotFound(p) => write!(f, "Missing verifier at {}", p.display()),
            Gate6Error::ExecutionFailure(m) => write!(f, "Verifier spawn error: {}", m),
            Gate6Error::VerificationRejected { exit_code, stderr } => {
                write!(f, "Gate 6 FAILED (exit={}): {}", exit_code, stderr.trim())
            }
            Gate6Error::MalformedReport(m) => write!(f, "Malformed JSON report: {}", m),
            Gate6Error::NodeCountMismatch { expected, actual } => {
                write!(f, "Node count mismatch: expected {}, got {}", expected, actual)
            }
            Gate6Error::SchemaVersionDrift { expected, actual } => {
                write!(f, "Schema version drift: expected '{}', got '{}'", expected, actual)
            }
            Gate6Error::MerkleRootMismatch { expected, actual } => {
                write!(f, "Merkle root mismatch: expected '{}', got '{}'", expected, actual)
            }
            Gate6Error::InvalidTransitionOrigin { current } => {
                write!(f, "Invalid origin {:?}; must be S4McpEgressRouter", current)
            }
        }
    }
}

impl std::error::Error for Gate6Error {}

fn extract_json_str(json: &str, key: &str) -> Result<String, Gate6Error> {
    let needle = format!("\"{}\":", key);
    let idx = json.find(&needle).ok_or_else(|| Gate6Error::MalformedReport(key.into()))? + needle.len();
    let rest = json[idx..].trim_start();
    if !rest.starts_with('"') {
        return Err(Gate6Error::MalformedReport(format!("Non-string for {}", key)));
    }
    let slice = &rest[1..];
    let end = slice.find('"').ok_or_else(|| Gate6Error::MalformedReport(key.into()))?;
    Ok(slice[..end].to_string())
}

fn extract_json_usize(json: &str, key: &str) -> Result<usize, Gate6Error> {
    let needle = format!("\"{}\":", key);
    let idx = json.find(&needle).ok_or_else(|| Gate6Error::MalformedReport(key.into()))? + needle.len();
    let digits: String = json[idx..].trim_start().chars().take_while(|c| c.is_ascii_digit()).collect();
    digits.parse::<usize>().map_err(|_| Gate6Error::MalformedReport(key.into()))
}

pub fn run_gate6_verification(
    verifier_bin: &Path,
    workspace_dir: &Path,
    pinned_merkle_root: Option<&str>,
) -> Result<Gate6Attestation, Gate6Error> {
    if !verifier_bin.exists() {
        return Err(Gate6Error::VerifierBinaryNotFound(verifier_bin.to_path_buf()));
    }
    let output = Command::new(verifier_bin)
        .arg("--workspace")
        .arg(workspace_dir)
        .output()
        .map_err(|e| Gate6Error::ExecutionFailure(e.to_string()))?;

    let exit_code = output.status.code().unwrap_or(-1);
    if !output.status.success() {
        return Err(Gate6Error::VerificationRejected {
            exit_code,
            stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
        });
    }

    let stdout = String::from_utf8(output.stdout)
        .map_err(|e| Gate6Error::MalformedReport(e.to_string()))?;
    if extract_json_str(&stdout, "status")? != "PASS" {
        return Err(Gate6Error::MalformedReport("status != PASS".into()));
    }

    let verified_nodes = extract_json_usize(&stdout, "verified_nodes")?;
    let verified_dag_edges = extract_json_usize(&stdout, "verified_dag_edges")?;
    let schema_version = extract_json_str(&stdout, "schema_version")?;
    let schema_sha256 = extract_json_str(&stdout, "schema_sha256")?;
    let merkle_root_sha256 = extract_json_str(&stdout, "merkle_root_sha256")?;

    if verified_nodes != EXPECTED_NODE_COUNT {
        return Err(Gate6Error::NodeCountMismatch { expected: EXPECTED_NODE_COUNT, actual: verified_nodes });
    }
    if schema_version != EXPECTED_SCHEMA_VERSION {
        return Err(Gate6Error::SchemaVersionDrift { expected: EXPECTED_SCHEMA_VERSION.into(), actual: schema_version });
    }
    if let Some(pinned) = pinned_merkle_root {
        if merkle_root_sha256 != pinned {
            return Err(Gate6Error::MerkleRootMismatch { expected: pinned.into(), actual: merkle_root_sha256 });
        }
    }

    Ok(Gate6Attestation {
        verified_nodes,
        verified_dag_edges,
        schema_version,
        schema_sha256,
        merkle_root_sha256,
    })
}

pub fn advance_to_s5_sealed(
    current_stage: FsmStage,
    verifier_bin: &Path,
    workspace_dir: &Path,
    pinned_merkle_root: Option<&str>,
) -> Result<(FsmStage, Gate6Attestation), Gate6Error> {
    if current_stage != FsmStage::S4McpEgressRouter {
        return Err(Gate6Error::InvalidTransitionOrigin { current: current_stage });
    }
    let att = run_gate6_verification(verifier_bin, workspace_dir, pinned_merkle_root)?;
    Ok((FsmStage::S5SealedCorpus, att))
}