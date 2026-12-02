use crate::cbor::{CborReader, CborWriter};
use crate::{CodecError, PROTOCOL_MAJOR, PROTOCOL_MINOR};
use hmac::{Hmac, Mac};
use sha2::Sha256;

use std::time::{SystemTime, UNIX_EPOCH};

type HmacSha256 = Hmac<Sha256>;
pub const HELLO_SCHEMA: u64 = 1;
pub const WELCOME_SCHEMA: u64 = 2;
pub const ROLE_CLIENT: u64 = 0;
pub const ROLE_MERCURY: u64 = 1;
pub const ROLE_SERENITY: u64 = 2;
pub const ROLE_KERNEL: u64 = 3;
pub const ROLE_SUPERVISOR: u64 = 4;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    Client,
    Mercury,
    Serenity,
    Kernel,
    Supervisor,
}

impl Role {
    fn as_u64(self) -> u64 {
        match self {
            Self::Client => ROLE_CLIENT,
            Self::Mercury => ROLE_MERCURY,
            Self::Serenity => ROLE_SERENITY,
            Self::Kernel => ROLE_KERNEL,
            Self::Supervisor => ROLE_SUPERVISOR,
        }
    }
    fn from_u64(v: u64) -> Result<Self, CodecError> {
        match v {
            ROLE_CLIENT => Ok(Self::Client),
            ROLE_MERCURY => Ok(Self::Mercury),
            ROLE_SERENITY => Ok(Self::Serenity),
            ROLE_KERNEL => Ok(Self::Kernel),
            ROLE_SUPERVISOR => Ok(Self::Supervisor),
            _ => Err(CodecError::RoleUnauthorized),
        }
    }
}

#[derive(Debug, Clone)]
pub struct Hello<'a> {
    pub role: Role,
    pub process_name: &'a str,
    pub process_version: &'a str,
    pub supported_major_min: u64,
    pub supported_major_max: u64,
    pub supported_minor_max: u64,
    pub requested_capabilities: &'a [u8],
    pub nonce: &'a [u8; 32],
    pub evidence_mode: u64,
    pub proof: &'a [u8; 32],
}

#[derive(Debug, Clone)]
pub struct Welcome {
    pub session_id: [u8; 16],
    pub assigned_sender_id: u32,
    pub selected_major: u64,
    pub selected_minor: u64,
    pub selected_codec: u64,
    pub session_nonce: [u8; 32],
    pub max_payload: u64,
    pub heartbeat_interval_ms: u64,
    pub capability_digest: [u8; 32],
    pub policy_digest: [u8; 32],
    pub server_time_ms: u64,
    pub proof: [u8; 32],
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HandshakePhase {
    AwaitHello,
    HelloAccepted,
    Established,
    Rejected,
}

#[derive(Debug)]
pub struct Handshake {
    pub phase: HandshakePhase,
    pub local_role: Role,
    pub local_sender_id: u32,
    pub bootstrap_secret: Vec<u8>,
    pub session_key: Option<[u8; 32]>,
    pub session_id: Option<[u8; 16]>,
}

impl Handshake {
    pub fn new(
        local_role: Role,
        local_sender_id: u32,
        bootstrap_secret: &[u8],
    ) -> Result<Self, CodecError> {
        if bootstrap_secret.len() < 32 {
            return Err(CodecError::BadAuth);
        }
        Ok(Self {
            phase: HandshakePhase::AwaitHello,
            local_role,
            local_sender_id,
            bootstrap_secret: bootstrap_secret.to_vec(),
            session_key: None,
            session_id: None,
        })
    }

    pub fn accept_hello<'a>(
        &mut self,
        payload: &'a [u8],
        expected_capability_digest: &[u8; 32],
        server_nonce: [u8; 32],
        session_id: [u8; 16],
    ) -> Result<(Hello<'a>, Welcome), CodecError> {
        if self.phase != HandshakePhase::AwaitHello {
            return Err(CodecError::HandshakeState);
        }
        let hello = decode_hello(payload)?;
        if hello.supported_major_min > PROTOCOL_MAJOR as u64
            || hello.supported_major_max < PROTOCOL_MAJOR as u64
            || hello.supported_minor_max < PROTOCOL_MINOR as u64
        {
            self.phase = HandshakePhase::Rejected;
            return Err(CodecError::UnsupportedVersion);
        }
        if hello.nonce.iter().all(|b| *b == 0) || server_nonce.iter().all(|b| *b == 0) {
            self.phase = HandshakePhase::Rejected;
            return Err(CodecError::NonceInvalid);
        }
        let proof_input = hello_without_proof(payload)?;
        let expected = hmac32(&self.bootstrap_secret, &proof_input)?;
        if !constant_time_eq(&expected, hello.proof) {
            self.phase = HandshakePhase::Rejected;
            return Err(CodecError::BadAuth);
        }
        let key = hkdf_session_key(&self.bootstrap_secret, hello.nonce, &server_nonce)?;
        self.session_key = Some(key);
        self.session_id = Some(session_id);
        self.phase = HandshakePhase::HelloAccepted;
        let mut welcome = Welcome {
            session_id,
            assigned_sender_id: self.local_sender_id,
            selected_major: PROTOCOL_MAJOR as u64,
            selected_minor: PROTOCOL_MINOR as u64,
            selected_codec: 1,
            session_nonce: server_nonce,
            max_payload: crate::MAX_PAYLOAD_BYTES as u64,
            heartbeat_interval_ms: 10_000,
            capability_digest: *expected_capability_digest,
            policy_digest: [0; 32],
            server_time_ms: unix_time_ms(),
            proof: [0; 32],
        };
        let unsigned = encode_welcome_without_proof(&welcome);
        welcome.proof = hmac32(&key, &unsigned)?;
        self.phase = HandshakePhase::Established;
        Ok((hello, welcome))
    }

    pub fn verify_welcome(
        &mut self,
        payload: &[u8],
        hello_nonce: &[u8; 32],
        expected_capability_digest: &[u8; 32],
    ) -> Result<Welcome, CodecError> {
        if self.phase != HandshakePhase::AwaitHello {
            return Err(CodecError::HandshakeState);
        }
        let welcome = decode_welcome(payload)?;
        if welcome.selected_major != PROTOCOL_MAJOR as u64
            || welcome.selected_minor > PROTOCOL_MINOR as u64
            || welcome.session_nonce.iter().all(|b| *b == 0)
        {
            self.phase = HandshakePhase::Rejected;
            return Err(CodecError::UnsupportedVersion);
        }
        if &welcome.capability_digest != expected_capability_digest {
            self.phase = HandshakePhase::Rejected;
            return Err(CodecError::CapabilityMismatch);
        }
        let key = hkdf_session_key(&self.bootstrap_secret, hello_nonce, &welcome.session_nonce)?;
        let unsigned = encode_welcome_without_proof(&welcome);
        let expected = hmac32(&key, &unsigned)?;
        if !constant_time_eq(&expected, &welcome.proof) {
            self.phase = HandshakePhase::Rejected;
            return Err(CodecError::BadAuth);
        }
        self.session_key = Some(key);
        self.session_id = Some(welcome.session_id);
        self.phase = HandshakePhase::Established;
        Ok(welcome)
    }
}

pub fn encode_hello(
    role: Role,
    process_name: &str,
    process_version: &str,
    requested_capabilities: &[u8],
    nonce: [u8; 32],
    evidence_mode: u64,
    bootstrap_secret: &[u8],
) -> Result<Vec<u8>, CodecError> {
    if process_name.len() > 65_536
        || process_version.len() > 65_536
        || requested_capabilities.len() > 65_536
        || nonce.iter().all(|b| *b == 0)
    {
        return Err(CodecError::InvalidMessage);
    }
    let mut unsigned = Vec::with_capacity(256);
    encode_hello_fields(
        &mut unsigned,
        role,
        process_name,
        process_version,
        requested_capabilities,
        &nonce,
        evidence_mode,
        None,
    );
    let proof = hmac32(bootstrap_secret, &unsigned)?;
    let mut signed = Vec::with_capacity(unsigned.len() + 40);
    encode_hello_fields(
        &mut signed,
        role,
        process_name,
        process_version,
        requested_capabilities,
        &nonce,
        evidence_mode,
        Some(&proof),
    );
    Ok(signed)
}

#[allow(clippy::too_many_arguments)]
fn encode_hello_fields(
    out: &mut Vec<u8>,
    role: Role,
    process_name: &str,
    process_version: &str,
    requested_capabilities: &[u8],
    nonce: &[u8; 32],
    evidence_mode: u64,
    proof: Option<&[u8; 32]>,
) {
    CborWriter::map(out, if proof.is_some() { 12 } else { 11 });
    CborWriter::uint(out, 0);
    CborWriter::uint(out, HELLO_SCHEMA);
    CborWriter::uint(out, 1);
    CborWriter::uint(out, 1);
    CborWriter::uint(out, 2);
    CborWriter::uint(out, role.as_u64());
    CborWriter::uint(out, 3);
    CborWriter::text(out, process_name);
    CborWriter::uint(out, 4);
    CborWriter::text(out, process_version);
    CborWriter::uint(out, 5);
    CborWriter::uint(out, PROTOCOL_MAJOR as u64);
    CborWriter::uint(out, 6);
    CborWriter::uint(out, PROTOCOL_MAJOR as u64);
    CborWriter::uint(out, 7);
    CborWriter::uint(out, PROTOCOL_MINOR as u64);
    CborWriter::uint(out, 8);
    CborWriter::bytes(out, requested_capabilities);
    CborWriter::uint(out, 9);
    CborWriter::bytes(out, nonce);
    CborWriter::uint(out, 10);
    CborWriter::uint(out, evidence_mode);
    if let Some(proof) = proof {
        CborWriter::uint(out, 11);
        CborWriter::bytes(out, proof);
    }
}

fn decode_hello<'a>(payload: &'a [u8]) -> Result<Hello<'a>, CodecError> {
    let mut r = CborReader::new(payload);
    let count = r.map_len()?;
    if count != 12 {
        return Err(CodecError::HandshakeInvalid);
    }
    let mut prev = None;
    let mut schema = None;
    let mut version = None;
    let mut role = None;
    let mut name = None;
    let mut proc_version = None;
    let mut major_min = None;
    let mut major_max = None;
    let mut minor_max = None;
    let mut caps = None;
    let mut nonce = None;
    let mut mode = None;
    let mut proof = None;
    for _ in 0..count {
        let k = r.key(prev)?;
        prev = Some(k);
        match k {
            0 => schema = Some(r.uint()?),
            1 => version = Some(r.uint()?),
            2 => role = Some(Role::from_u64(r.uint()?)?),
            3 => name = Some(r.text()?),
            4 => proc_version = Some(r.text()?),
            5 => major_min = Some(r.uint()?),
            6 => major_max = Some(r.uint()?),
            7 => minor_max = Some(r.uint()?),
            8 => caps = Some(r.bytes()?),
            9 => nonce = Some(r.bytes()?),
            10 => mode = Some(r.uint()?),
            11 => proof = Some(r.bytes()?),
            _ => return Err(CodecError::HandshakeInvalid),
        }
    }
    r.end_container();
    r.finish()?;
    let nonce = nonce.ok_or(CodecError::HandshakeInvalid)?;
    let proof = proof.ok_or(CodecError::HandshakeInvalid)?;
    Ok(Hello {
        role: role.ok_or(CodecError::HandshakeInvalid)?,
        process_name: name.ok_or(CodecError::HandshakeInvalid)?,
        process_version: proc_version.ok_or(CodecError::HandshakeInvalid)?,
        supported_major_min: major_min.ok_or(CodecError::HandshakeInvalid)?,
        supported_major_max: major_max.ok_or(CodecError::HandshakeInvalid)?,
        supported_minor_max: minor_max.ok_or(CodecError::HandshakeInvalid)?,
        requested_capabilities: caps.ok_or(CodecError::HandshakeInvalid)?,
        nonce: nonce.try_into().map_err(|_| CodecError::HandshakeInvalid)?,
        evidence_mode: mode.ok_or(CodecError::HandshakeInvalid)?,
        proof: proof.try_into().map_err(|_| CodecError::HandshakeInvalid)?,
    })?
    .filter_schema(schema, version)
}

trait HelloExt<'a> {
    fn filter_schema(self, schema: Option<u64>, version: Option<u64>) -> Result<Self, CodecError>
    where
        Self: Sized;
}
impl<'a> HelloExt<'a> for Hello<'a> {
    fn filter_schema(self, schema: Option<u64>, version: Option<u64>) -> Result<Self, CodecError> {
        if schema != Some(HELLO_SCHEMA) || version != Some(1) {
            Err(CodecError::HandshakeInvalid)
        } else {
            Ok(self)
        }
    }
}

fn hello_without_proof(payload: &[u8]) -> Result<Vec<u8>, CodecError> {
    let hello = decode_hello(payload)?;
    let mut out = Vec::with_capacity(payload.len());
    encode_hello_fields(
        &mut out,
        hello.role,
        hello.process_name,
        hello.process_version,
        hello.requested_capabilities,
        hello.nonce,
        hello.evidence_mode,
        None,
    );
    Ok(out)
}

fn encode_welcome_without_proof(w: &Welcome) -> Vec<u8> {
    let mut out = Vec::with_capacity(256);
    CborWriter::map(&mut out, 13);
    CborWriter::uint(&mut out, 0);
    CborWriter::uint(&mut out, WELCOME_SCHEMA);
    CborWriter::uint(&mut out, 1);
    CborWriter::uint(&mut out, 1);
    CborWriter::uint(&mut out, 2);
    CborWriter::bytes(&mut out, &w.session_id);
    CborWriter::uint(&mut out, 3);
    CborWriter::uint(&mut out, w.assigned_sender_id as u64);
    CborWriter::uint(&mut out, 4);
    CborWriter::uint(&mut out, w.selected_major);
    CborWriter::uint(&mut out, 5);
    CborWriter::uint(&mut out, w.selected_minor);
    CborWriter::uint(&mut out, 6);
    CborWriter::uint(&mut out, w.selected_codec);
    CborWriter::uint(&mut out, 7);
    CborWriter::bytes(&mut out, &w.session_nonce);
    CborWriter::uint(&mut out, 8);
    CborWriter::uint(&mut out, w.max_payload);
    CborWriter::uint(&mut out, 9);
    CborWriter::uint(&mut out, w.heartbeat_interval_ms);
    CborWriter::uint(&mut out, 10);
    CborWriter::bytes(&mut out, &w.capability_digest);
    CborWriter::uint(&mut out, 11);
    CborWriter::bytes(&mut out, &w.policy_digest);
    CborWriter::uint(&mut out, 12);
    CborWriter::uint(&mut out, w.server_time_ms);
    out
}

pub fn encode_welcome(w: &Welcome) -> Result<Vec<u8>, CodecError> {
    let mut out = encode_welcome_without_proof(w);
    // Re-encode with proof as key 13 so the signed form is canonical and the
    // proof is not part of the bytes used to compute itself.
    out.clear();
    CborWriter::map(&mut out, 14);
    let unsigned = encode_welcome_without_proof(w);
    // The unsigned encoding is already canonical; append its map body without
    // the leading map header, then replace the count with 13.
    let (_, body) = unsigned.split_at(1);
    out.extend_from_slice(body);
    CborWriter::uint(&mut out, 13);
    CborWriter::bytes(&mut out, &w.proof);
    Ok(out)
}

fn decode_welcome(payload: &[u8]) -> Result<Welcome, CodecError> {
    let mut r = CborReader::new(payload);
    let count = r.map_len()?;
    if count != 14 {
        return Err(CodecError::HandshakeInvalid);
    }
    let mut prev = None;
    let mut vals: [Option<u64>; 9] = [None; 9];
    let mut session = None;
    let mut nonce = None;
    let mut cap = None;
    let mut policy = None;
    let mut proof = None;
    for _ in 0..count {
        let k = r.key(prev)?;
        prev = Some(k);
        match k {
            0 | 1 | 3 | 4 | 5 | 6 | 8 | 9 | 12 => {
                let v = r.uint()?;
                let idx = match k {
                    0 => 0,
                    1 => 1,
                    3 => 2,
                    4 => 3,
                    5 => 4,
                    6 => 5,
                    8 => 6,
                    9 => 7,
                    12 => 8,
                    _ => unreachable!(),
                };
                vals[idx] = Some(v);
            }
            2 => session = Some(r.bytes()?),
            7 => nonce = Some(r.bytes()?),
            10 => cap = Some(r.bytes()?),
            11 => policy = Some(r.bytes()?),
            13 => proof = Some(r.bytes()?),
            _ => return Err(CodecError::HandshakeInvalid),
        }
    }
    r.end_container();
    r.finish()?;
    if vals[0] != Some(WELCOME_SCHEMA) || vals[1] != Some(1) {
        return Err(CodecError::HandshakeInvalid);
    }
    Ok(Welcome {
        session_id: session
            .ok_or(CodecError::HandshakeInvalid)?
            .try_into()
            .map_err(|_| CodecError::HandshakeInvalid)?,
        assigned_sender_id: vals[2].ok_or(CodecError::HandshakeInvalid)? as u32,
        selected_major: vals[3].ok_or(CodecError::HandshakeInvalid)?,
        selected_minor: vals[4].ok_or(CodecError::HandshakeInvalid)?,
        selected_codec: vals[5].ok_or(CodecError::HandshakeInvalid)?,
        session_nonce: nonce
            .ok_or(CodecError::HandshakeInvalid)?
            .try_into()
            .map_err(|_| CodecError::HandshakeInvalid)?,
        max_payload: vals[6].ok_or(CodecError::HandshakeInvalid)?,
        heartbeat_interval_ms: vals[7].ok_or(CodecError::HandshakeInvalid)?,
        capability_digest: cap
            .ok_or(CodecError::HandshakeInvalid)?
            .try_into()
            .map_err(|_| CodecError::HandshakeInvalid)?,
        policy_digest: policy
            .ok_or(CodecError::HandshakeInvalid)?
            .try_into()
            .map_err(|_| CodecError::HandshakeInvalid)?,
        server_time_ms: vals[8].ok_or(CodecError::HandshakeInvalid)?,
        proof: proof
            .ok_or(CodecError::HandshakeInvalid)?
            .try_into()
            .map_err(|_| CodecError::HandshakeInvalid)?,
    })
}

fn hmac32(key: &[u8], data: &[u8]) -> Result<[u8; 32], CodecError> {
    let mut mac = HmacSha256::new_from_slice(key).map_err(|_| CodecError::BadAuth)?;
    mac.update(data);
    Ok(mac.finalize().into_bytes().into())
}

fn hkdf_session_key(
    secret: &[u8],
    client_nonce: &[u8; 32],
    server_nonce: &[u8; 32],
) -> Result<[u8; 32], CodecError> {
    let mut salt = Vec::with_capacity(64);
    salt.extend_from_slice(client_nonce);
    salt.extend_from_slice(server_nonce);
    let prk = hmac32(&salt, secret)?;
    hmac32(&prk, b"MSIPC/1.0 session key\x01")
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}
fn unix_time_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hello_round_trip_and_authentication() {
        let secret = [7u8; 32];
        let nonce = [9u8; 32];
        let payload = encode_hello(
            Role::Mercury,
            "mercury",
            "0.1",
            b"telemetry",
            nonce,
            1,
            &secret,
        )
        .expect("hello");
        let mut server = Handshake::new(Role::Kernel, 1, &secret).expect("server");
        let (hello, welcome) = server
            .accept_hello(&payload, &[3u8; 32], [8u8; 32], [4u8; 16])
            .expect("accept");
        assert_eq!(hello.role, Role::Mercury);
        assert_eq!(server.phase, HandshakePhase::Established);
        let signed = encode_welcome(&welcome).expect("welcome");
        let mut client = Handshake::new(Role::Mercury, 2, &secret).expect("client");
        let verified = client
            .verify_welcome(&signed, &nonce, &[3u8; 32])
            .expect("verify");
        assert_eq!(verified.session_id, [4u8; 16]);
    }
    #[test]
    fn altered_hello_proof_is_rejected() {
        let secret = [7u8; 32];
        let mut payload = encode_hello(
            Role::Serenity,
            "serenity",
            "0.1",
            b"policy",
            [9u8; 32],
            1,
            &secret,
        )
        .expect("hello");
        *payload.last_mut().expect("proof") ^= 1;
        let mut server = Handshake::new(Role::Kernel, 1, &secret).expect("server");
        assert!(matches!(
            server.accept_hello(&payload, &[0; 32], [8u8; 32], [4u8; 16]),
            Err(CodecError::BadAuth)
        ));
    }
}
