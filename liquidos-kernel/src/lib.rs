#![forbid(unsafe_code)]
#![deny(clippy::all)]

use crc32c::crc32c;
use hmac::{Hmac, Mac};
use sha2::Sha256;
use std::fmt;

pub mod cbor;
pub mod handshake;
pub mod notify;
pub mod ring;

pub const HEADER_BYTES: usize = 96;
pub const TAG_BYTES: usize = 16;
pub const MAX_PAYLOAD_BYTES: usize = 1_048_576;
pub const MAX_FRAME_BYTES: usize = HEADER_BYTES + MAX_PAYLOAD_BYTES + TAG_BYTES;
pub const PROTOCOL_MAJOR: u8 = 1;
pub const PROTOCOL_MINOR: u8 = 0;
pub const CODEC_DETERMINISTIC_CBOR: u8 = 1;

type HmacSha256 = Hmac<Sha256>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CodecError {
    Truncated,
    BadMagic,
    UnsupportedVersion,
    BadHeaderLength,
    BadHeaderWords,
    BadReserved,
    PayloadTooLarge,
    BadCrc,
    BadAuth,
    BadFlags,
    BadSession,
    SessionRequired,
    Replay,
    InvalidDeadline,
    InvalidMessage,
    ArenaExhausted,
    CborInvalid,
    HandshakeInvalid,
    HandshakeState,
    RoleUnauthorized,
    NonceInvalid,
    CapabilityMismatch,
}

impl fmt::Display for CodecError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{self:?}")
    }
}

impl std::error::Error for CodecError {}

/// Fixed-capacity bump arena for bounded request-local allocations.
///
/// The frame decoder does not copy payload bytes into this arena. It returns
/// borrowed slices into the caller-owned transport buffer. The arena exists
/// for bounded decoded metadata, normalized strings, and response assembly.
#[derive(Debug)]
pub struct BumpArena {
    storage: Vec<u8>,
    cursor: usize,
}

impl BumpArena {
    pub fn new(capacity: usize) -> Self {
        Self {
            storage: vec![0; capacity],
            cursor: 0,
        }
    }

    pub fn capacity(&self) -> usize {
        self.storage.len()
    }
    pub fn used(&self) -> usize {
        self.cursor
    }
    pub fn remaining(&self) -> usize {
        self.storage.len().saturating_sub(self.cursor)
    }

    pub fn reset(&mut self) {
        self.cursor = 0;
    }

    pub fn alloc(&mut self, len: usize, align: usize) -> Result<&mut [u8], CodecError> {
        if align == 0 || !align.is_power_of_two() {
            return Err(CodecError::ArenaExhausted);
        }
        let mask = align - 1;
        let start = self
            .cursor
            .checked_add(mask)
            .ok_or(CodecError::ArenaExhausted)?
            & !mask;
        let end = start.checked_add(len).ok_or(CodecError::ArenaExhausted)?;
        if end > self.storage.len() {
            return Err(CodecError::ArenaExhausted);
        }
        self.cursor = end;
        Ok(&mut self.storage[start..end])
    }

    pub fn alloc_bytes(&mut self, bytes: &[u8]) -> Result<&mut [u8], CodecError> {
        let out = self.alloc(bytes.len(), 1)?;
        out.copy_from_slice(bytes);
        Ok(out)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FrameHeader {
    pub flags: u8,
    pub message_type: u16,
    pub codec: u8,
    pub payload_len: u32,
    pub stream_id: u32,
    pub sequence: u64,
    pub request_id: [u8; 16],
    pub session_id: [u8; 16],
    pub sender_id: u32,
    pub sent_mono_ns: u64,
    pub deadline_mono_ns: u64,
}

impl FrameHeader {
    pub fn new(message_type: u16, flags: u8, payload_len: usize) -> Result<Self, CodecError> {
        if payload_len > MAX_PAYLOAD_BYTES {
            return Err(CodecError::PayloadTooLarge);
        }
        Ok(Self {
            flags,
            message_type,
            codec: CODEC_DETERMINISTIC_CBOR,
            payload_len: payload_len as u32,
            stream_id: 0,
            sequence: 0,
            request_id: [0; 16],
            session_id: [0; 16],
            sender_id: 0,
            sent_mono_ns: 0,
            deadline_mono_ns: 0,
        })
    }

    pub fn encode(&self, out: &mut [u8; HEADER_BYTES]) -> Result<(), CodecError> {
        if self.payload_len as usize > MAX_PAYLOAD_BYTES {
            return Err(CodecError::PayloadTooLarge);
        }
        out.fill(0);
        out[0..4].copy_from_slice(b"MSIP");
        out[4] = PROTOCOL_MAJOR;
        out[5] = PROTOCOL_MINOR;
        out[6] = 12;
        out[7] = self.flags;
        out[8..10].copy_from_slice(&self.message_type.to_be_bytes());
        out[10] = self.codec;
        out[12..14].copy_from_slice(&(HEADER_BYTES as u16).to_be_bytes());
        out[16..20].copy_from_slice(&self.payload_len.to_be_bytes());
        out[20..24].copy_from_slice(&self.stream_id.to_be_bytes());
        out[24..32].copy_from_slice(&self.sequence.to_be_bytes());
        out[32..48].copy_from_slice(&self.request_id);
        out[48..64].copy_from_slice(&self.session_id);
        out[64..68].copy_from_slice(&self.sender_id.to_be_bytes());
        out[72..80].copy_from_slice(&self.sent_mono_ns.to_be_bytes());
        out[80..88].copy_from_slice(&self.deadline_mono_ns.to_be_bytes());
        let crc = crc32c(&out[0..88]);
        out[88..92].copy_from_slice(&crc.to_be_bytes());
        Ok(())
    }

    pub fn decode(bytes: &[u8; HEADER_BYTES]) -> Result<Self, CodecError> {
        if &bytes[0..4] != b"MSIP" {
            return Err(CodecError::BadMagic);
        }
        if bytes[4] != PROTOCOL_MAJOR || bytes[5] > PROTOCOL_MINOR {
            return Err(CodecError::UnsupportedVersion);
        }
        if bytes[6] != 12 {
            return Err(CodecError::BadHeaderWords);
        }
        if u16::from_be_bytes([bytes[12], bytes[13]]) as usize != HEADER_BYTES {
            return Err(CodecError::BadHeaderLength);
        }
        if bytes[11] != 0
            || bytes[14] != 0
            || bytes[15] != 0
            || bytes[68..72].iter().any(|b| *b != 0)
            || bytes[92..96].iter().any(|b| *b != 0)
        {
            return Err(CodecError::BadReserved);
        }
        let expected_crc = u32::from_be_bytes(bytes[88..92].try_into().expect("fixed slice"));
        if crc32c(&bytes[0..88]) != expected_crc {
            return Err(CodecError::BadCrc);
        }
        let payload_len = u32::from_be_bytes(bytes[16..20].try_into().expect("fixed slice"));
        if payload_len as usize > MAX_PAYLOAD_BYTES {
            return Err(CodecError::PayloadTooLarge);
        }
        let flags = bytes[7];
        let class = flags & 0x07;
        if class.count_ones() != 1 {
            return Err(CodecError::BadFlags);
        }
        Ok(Self {
            flags,
            message_type: u16::from_be_bytes(bytes[8..10].try_into().expect("fixed slice")),
            codec: bytes[10],
            payload_len,
            stream_id: u32::from_be_bytes(bytes[20..24].try_into().expect("fixed slice")),
            sequence: u64::from_be_bytes(bytes[24..32].try_into().expect("fixed slice")),
            request_id: bytes[32..48].try_into().expect("fixed slice"),
            session_id: bytes[48..64].try_into().expect("fixed slice"),
            sender_id: u32::from_be_bytes(bytes[64..68].try_into().expect("fixed slice")),
            sent_mono_ns: u64::from_be_bytes(bytes[72..80].try_into().expect("fixed slice")),
            deadline_mono_ns: u64::from_be_bytes(bytes[80..88].try_into().expect("fixed slice")),
        })
    }
}

pub struct FrameRef<'a> {
    pub header: FrameHeader,
    pub payload: &'a [u8],
    pub auth_tag: &'a [u8; TAG_BYTES],
}

pub struct FrameCodec;

impl FrameCodec {
    /// Parse without copying payload bytes. The caller owns `bytes` until the
    /// returned FrameRef is dropped.
    pub fn borrow<'a>(
        bytes: &'a [u8],
        key: Option<&[u8]>,
        session: Option<[u8; 16]>,
        last_sequence: u64,
    ) -> Result<FrameRef<'a>, CodecError> {
        if bytes.len() < HEADER_BYTES + TAG_BYTES {
            return Err(CodecError::Truncated);
        }
        let header: &[u8; HEADER_BYTES] =
            bytes[0..HEADER_BYTES].try_into().expect("length checked");
        let decoded = FrameHeader::decode(header)?;
        let total = HEADER_BYTES
            .checked_add(decoded.payload_len as usize)
            .and_then(|n| n.checked_add(TAG_BYTES))
            .ok_or(CodecError::PayloadTooLarge)?;
        if bytes.len() < total {
            return Err(CodecError::Truncated);
        }
        if bytes.len() != total {
            return Err(CodecError::InvalidMessage);
        }
        if decoded.sequence <= last_sequence {
            return Err(CodecError::Replay);
        }
        if let Some(expected) = session {
            if decoded.session_id != expected {
                return Err(CodecError::BadSession);
            }
        }
        let payload_end = HEADER_BYTES + decoded.payload_len as usize;
        let tag: &[u8; TAG_BYTES] = bytes[payload_end..payload_end + TAG_BYTES]
            .try_into()
            .expect("length checked");
        if let Some(secret) = key {
            let mut mac = HmacSha256::new_from_slice(secret).map_err(|_| CodecError::BadAuth)?;
            let mut auth_header = [0u8; HEADER_BYTES];
            auth_header.copy_from_slice(header);
            auth_header[88..92].fill(0);
            mac.update(&auth_header);
            mac.update(&bytes[HEADER_BYTES..payload_end]);
            let expected = mac.finalize().into_bytes();
            if expected[..TAG_BYTES] != tag[..] {
                return Err(CodecError::BadAuth);
            }
        }
        Ok(FrameRef {
            header: decoded,
            payload: &bytes[HEADER_BYTES..payload_end],
            auth_tag: tag,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KernelState {
    Booting,
    Listening,
    Ready,
    Draining,
    Stopped,
}

#[derive(Debug)]
pub struct KernelConfig {
    pub arena_bytes: usize,
    pub max_payload_bytes: usize,
    pub sender_id: u32,
}

impl Default for KernelConfig {
    fn default() -> Self {
        Self {
            arena_bytes: 256 * 1024,
            max_payload_bytes: MAX_PAYLOAD_BYTES,
            sender_id: 1,
        }
    }
}

#[derive(Debug)]
pub struct SessionState {
    pub session_id: [u8; 16],
    pub sender_id: u32,
    pub last_sequence: u64,
    pub authenticated: bool,
    pub ready: bool,
}

#[derive(Debug)]
pub struct Kernel {
    pub state: KernelState,
    pub config: KernelConfig,
    pub arena: BumpArena,
    pub session: Option<SessionState>,
}

impl Kernel {
    pub fn bootstrap(config: KernelConfig) -> Result<Self, CodecError> {
        if config.arena_bytes == 0 || config.max_payload_bytes > MAX_PAYLOAD_BYTES {
            return Err(CodecError::ArenaExhausted);
        }
        Ok(Self {
            state: KernelState::Listening,
            arena: BumpArena::new(config.arena_bytes),
            config,
            session: None,
        })
    }

    pub fn accept_authenticated_session(
        &mut self,
        session_id: [u8; 16],
        peer_sender_id: u32,
    ) -> Result<(), CodecError> {
        if self.state != KernelState::Listening {
            return Err(CodecError::InvalidMessage);
        }
        self.session = Some(SessionState {
            session_id,
            sender_id: peer_sender_id,
            last_sequence: 0,
            authenticated: true,
            ready: false,
        });
        self.state = KernelState::Ready;
        Ok(())
    }

    pub fn receive<'a>(&mut self, bytes: &'a [u8], key: &[u8]) -> Result<FrameRef<'a>, CodecError> {
        let session = self.session.as_ref().ok_or(CodecError::SessionRequired)?;
        let frame = FrameCodec::borrow(
            bytes,
            Some(key),
            Some(session.session_id),
            session.last_sequence,
        )?;
        if frame.header.sender_id != session.sender_id {
            return Err(CodecError::BadSession);
        }
        if frame.header.deadline_mono_ns != 0
            && frame.header.deadline_mono_ns < frame.header.sent_mono_ns
        {
            return Err(CodecError::InvalidDeadline);
        }
        let sequence = frame.header.sequence;
        if let Some(current) = self.session.as_mut() {
            current.last_sequence = sequence;
        }
        Ok(frame)
    }

    pub fn begin_shutdown(&mut self) {
        self.state = KernelState::Draining;
        self.arena.reset();
        self.state = KernelState::Stopped;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arena_is_bounded_and_reusable() {
        let mut arena = BumpArena::new(16);
        assert_eq!(arena.alloc(8, 8).expect("first allocation").len(), 8);
        assert!(arena.alloc(9, 1).is_err());
        arena.reset();
        assert_eq!(arena.used(), 0);
    }

    #[test]
    fn header_round_trip_and_crc() {
        let mut h = FrameHeader::new(0x0071, 0x01, 4).expect("header");
        h.sequence = 1;
        let mut bytes = [0u8; HEADER_BYTES];
        h.encode(&mut bytes).expect("encode");
        assert_eq!(FrameHeader::decode(&bytes).expect("decode"), h);
        bytes[24] ^= 1;
        assert_eq!(FrameHeader::decode(&bytes), Err(CodecError::BadCrc));
    }

    #[test]
    fn frame_payload_is_borrowed() {
        let payload = b"ping";
        let mut h = FrameHeader::new(0x0071, 0x01, payload.len()).expect("header");
        h.sequence = 1;
        let mut header = [0u8; HEADER_BYTES];
        h.encode(&mut header).expect("encode");
        let mut bytes = Vec::from(header);
        bytes.extend_from_slice(payload);
        bytes.extend_from_slice(&[0u8; TAG_BYTES]);
        let frame = FrameCodec::borrow(&bytes, None, None, 0).expect("borrow");
        assert_eq!(frame.payload, payload);
        assert_eq!(frame.payload.as_ptr(), bytes[HEADER_BYTES..].as_ptr());
    }
}
