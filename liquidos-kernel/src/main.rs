use liquidos_kernel::{Kernel, KernelConfig};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let config = KernelConfig::default();
    let mut kernel = Kernel::bootstrap(config)?;

    // Transport binding is intentionally kept outside the codec. A production
    // supervisor must create the restricted Unix socket/named pipe, authenticate
    // the peer, derive a session key, then call this boundary.
    let session_id = [0x11; 16];
    kernel.accept_authenticated_session(session_id, 2)?;

    println!(
        "LiquidOS capability kernel ready: state={:?}, arena={} bytes",
        kernel.state,
        kernel.arena.capacity()
    );

    // The first runtime slice is deliberately non-destructive. The next layer
    // should read a bounded frame from the authenticated transport and pass it to
    // `kernel.receive(&bytes, &session_key)`. Unknown messages fail closed.
    kernel.begin_shutdown();
    println!(
        "LiquidOS capability kernel stopped: state={:?}",
        kernel.state
    );
    Ok(())
}
