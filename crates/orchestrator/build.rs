use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let workspace_root = manifest_dir.parent().unwrap().parent().unwrap();
    let verifier_src = workspace_root.join("rust/gate6_verifier.rs");
    let bin_dir = workspace_root.join("bin");
    let verifier_bin = bin_dir.join("gate6_verifier");

    println!("cargo:rerun-if-changed={}", verifier_src.display());
    fs::create_dir_all(&bin_dir).expect("Failed creating workspace bin/ directory");

    let rustc = env::var("RUSTC").unwrap_or_else(|_| "rustc".to_string());
    let status = Command::new(rustc)
        .arg("-O")
        .arg(&verifier_src)
        .arg("-o")
        .arg(&verifier_bin)
        .status()
        .expect("Failed spawning rustc for gate6_verifier");

    assert!(status.success(), "rustc failed compiling gate6_verifier.rs");
}