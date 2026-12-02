use crate::notify::{Notification, EVENT_CLOSED, EVENT_DATA_AVAILABLE, EVENT_SPACE_AVAILABLE};
use hmac::{Hmac, Mac};
use sha2::Sha256;
use std::sync::{Arc, Mutex, MutexGuard};

const HMAC_TAG_BYTES: usize = 16;
pub const RIGHT_PRODUCE: u32 = 1 << 0;
pub const RIGHT_CONSUME: u32 = 1 << 1;
pub const RIGHT_CLOSE: u32 = 1 << 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RingError {
    InvalidGeometry,
    CapabilityDenied,
    CapabilityExpired,
    Full,
    Empty,
    Closed,
    Oversized,
    Corrupt,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CapabilityToken {
    pub channel_id: u64,
    pub rights: u32,
    pub epoch: u64,
    pub authenticator: [u8; HMAC_TAG_BYTES],
}

#[derive(Debug, Clone)]
pub struct CapabilityAuthority {
    secret: Arc<Vec<u8>>,
    epoch: u64,
}

impl CapabilityAuthority {
    pub fn new(secret: &[u8], epoch: u64) -> Result<Self, RingError> {
        if secret.len() < 32 {
            return Err(RingError::CapabilityDenied);
        }
        Ok(Self {
            secret: Arc::new(secret.to_vec()),
            epoch,
        })
    }
    pub fn issue(&self, channel_id: u64, rights: u32) -> CapabilityToken {
        let authenticator = self.mac(channel_id, rights, self.epoch);
        CapabilityToken {
            channel_id,
            rights,
            epoch: self.epoch,
            authenticator,
        }
    }
    pub fn rotate(&mut self, epoch: u64) {
        self.epoch = epoch;
    }
    fn mac(&self, channel_id: u64, rights: u32, epoch: u64) -> [u8; HMAC_TAG_BYTES] {
        let mut mac = Hmac::<Sha256>::new_from_slice(&self.secret).expect("validated secret");
        mac.update(b"liquidos-ring-capability-v1");
        mac.update(&channel_id.to_be_bytes());
        mac.update(&rights.to_be_bytes());
        mac.update(&epoch.to_be_bytes());
        let digest = mac.finalize().into_bytes();
        digest[..HMAC_TAG_BYTES].try_into().expect("fixed tag")
    }
    pub fn verify(
        &self,
        token: &CapabilityToken,
        channel_id: u64,
        right: u32,
    ) -> Result<(), RingError> {
        if token.channel_id != channel_id
            || token.epoch != self.epoch
            || token.rights & right != right
        {
            return Err(if token.epoch != self.epoch {
                RingError::CapabilityExpired
            } else {
                RingError::CapabilityDenied
            });
        }
        let expected = self.mac(token.channel_id, token.rights, token.epoch);
        if !constant_time_eq(&expected, &token.authenticator) {
            return Err(RingError::CapabilityDenied);
        }
        Ok(())
    }
}

#[derive(Debug)]
struct RingState {
    slots: Vec<Vec<u8>>,
    lengths: Vec<usize>,
    head: usize,
    tail: usize,
    count: usize,
    closed: bool,
    generation: u64,
}

#[derive(Debug, Clone)]
pub struct IpcRing {
    channel_id: u64,
    slot_bytes: usize,
    capacity: usize,
    state: Arc<Mutex<RingState>>,
    authority: CapabilityAuthority,
    notification: Notification,
}

impl IpcRing {
    pub fn new(
        channel_id: u64,
        capacity: usize,
        slot_bytes: usize,
        authority: CapabilityAuthority,
    ) -> Result<Self, RingError> {
        if channel_id == 0 || capacity < 2 || slot_bytes == 0 {
            return Err(RingError::InvalidGeometry);
        }
        let slots = (0..capacity).map(|_| vec![0u8; slot_bytes]).collect();
        Ok(Self {
            channel_id,
            slot_bytes,
            capacity,
            state: Arc::new(Mutex::new(RingState {
                slots,
                lengths: vec![0; capacity],
                head: 0,
                tail: 0,
                count: 0,
                closed: false,
                generation: 0,
            })),
            authority,
            notification: Notification::new(),
        })
    }
    pub fn channel_id(&self) -> u64 {
        self.channel_id
    }
    pub fn capacity(&self) -> usize {
        self.capacity
    }
    pub fn slot_bytes(&self) -> usize {
        self.slot_bytes
    }
    pub fn notifications(&self) -> Notification {
        self.notification.clone()
    }
    pub fn producer(&self, token: CapabilityToken) -> Result<Producer, RingError> {
        self.authority
            .verify(&token, self.channel_id, RIGHT_PRODUCE)?;
        Ok(Producer {
            ring: self.clone(),
            token,
        })
    }
    pub fn consumer(&self, token: CapabilityToken) -> Result<Consumer, RingError> {
        self.authority
            .verify(&token, self.channel_id, RIGHT_CONSUME)?;
        Ok(Consumer {
            ring: self.clone(),
            token,
        })
    }
    pub fn close(&self, token: &CapabilityToken) -> Result<(), RingError> {
        self.authority.verify(token, self.channel_id, RIGHT_CLOSE)?;
        let mut state = self.state.lock().map_err(|_| RingError::Corrupt)?;
        state.closed = true;
        drop(state);
        self.notification.signal(EVENT_CLOSED);
        Ok(())
    }
}

#[derive(Debug, Clone)]
pub struct Producer {
    ring: IpcRing,
    token: CapabilityToken,
}

impl Producer {
    pub fn try_reserve(&self) -> Result<WriteLease<'_>, RingError> {
        self.ring
            .authority
            .verify(&self.token, self.ring.channel_id, RIGHT_PRODUCE)?;
        let guard = self.ring.state.lock().map_err(|_| RingError::Corrupt)?;
        if guard.closed {
            return Err(RingError::Closed);
        }
        if guard.count == self.ring.capacity {
            return Err(RingError::Full);
        }
        let index = guard.tail;
        Ok(WriteLease {
            ring: &self.ring,
            guard,
            index,
        })
    }
    pub fn notify_future(&self) -> crate::notify::NotificationFuture {
        self.ring
            .notification
            .future(EVENT_SPACE_AVAILABLE | EVENT_CLOSED)
    }
}

pub struct WriteLease<'a> {
    ring: &'a IpcRing,
    guard: MutexGuard<'a, RingState>,
    index: usize,
}

impl<'a> WriteLease<'a> {
    pub fn payload_mut(&mut self) -> &mut [u8] {
        &mut self.guard.slots[self.index][..]
    }
    pub fn commit(mut self, len: usize) -> Result<(), RingError> {
        if len > self.ring.slot_bytes {
            return Err(RingError::Oversized);
        }
        self.guard.lengths[self.index] = len;
        self.guard.tail = (self.index + 1) % self.ring.capacity;
        self.guard.count += 1;
        self.guard.generation = self.guard.generation.wrapping_add(1);
        drop(self.guard);
        self.ring.notification.signal(EVENT_DATA_AVAILABLE);
        Ok(())
    }
}

#[derive(Debug, Clone)]
pub struct Consumer {
    ring: IpcRing,
    token: CapabilityToken,
}

impl Consumer {
    pub fn try_acquire(&self) -> Result<ReadLease<'_>, RingError> {
        self.ring
            .authority
            .verify(&self.token, self.ring.channel_id, RIGHT_CONSUME)?;
        let guard = self.ring.state.lock().map_err(|_| RingError::Corrupt)?;
        if guard.count == 0 {
            return if guard.closed {
                Err(RingError::Closed)
            } else {
                Err(RingError::Empty)
            };
        }
        let index = guard.head;
        Ok(ReadLease {
            ring: &self.ring,
            guard,
            index,
        })
    }
    pub fn notify_future(&self) -> crate::notify::NotificationFuture {
        self.ring
            .notification
            .future(EVENT_DATA_AVAILABLE | EVENT_CLOSED)
    }
}

pub struct ReadLease<'a> {
    ring: &'a IpcRing,
    guard: MutexGuard<'a, RingState>,
    index: usize,
}

impl<'a> ReadLease<'a> {
    pub fn payload(&self) -> &[u8] {
        let len = self.guard.lengths[self.index];
        &self.guard.slots[self.index][..len]
    }
    pub fn release(mut self) -> Result<(), RingError> {
        self.guard.lengths[self.index] = 0;
        self.guard.head = (self.index + 1) % self.ring.capacity;
        self.guard.count -= 1;
        drop(self.guard);
        self.ring.notification.signal(EVENT_SPACE_AVAILABLE);
        Ok(())
    }
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn capability_scopes_channel_and_right() {
        let authority = CapabilityAuthority::new(&[7u8; 32], 1).expect("authority");
        let ring = IpcRing::new(11, 2, 32, authority.clone()).expect("ring");
        let producer = ring
            .producer(authority.issue(11, RIGHT_PRODUCE))
            .expect("producer");
        assert!(ring.consumer(authority.issue(11, RIGHT_PRODUCE)).is_err());
        assert!(ring.producer(authority.issue(12, RIGHT_PRODUCE)).is_err());
        drop(producer);
    }
    #[test]
    fn write_and_read_without_payload_copy() {
        let authority = CapabilityAuthority::new(&[8u8; 32], 4).expect("authority");
        let ring = IpcRing::new(12, 2, 32, authority.clone()).expect("ring");
        let producer = ring
            .producer(authority.issue(12, RIGHT_PRODUCE))
            .expect("producer");
        let consumer = ring
            .consumer(authority.issue(12, RIGHT_CONSUME))
            .expect("consumer");
        let mut write = producer.try_reserve().expect("reserve");
        write.payload_mut()[..4].copy_from_slice(b"ping");
        let ptr = write.payload_mut().as_ptr();
        write.commit(4).expect("commit");
        let read = consumer.try_acquire().expect("acquire");
        assert_eq!(read.payload(), b"ping");
        assert_eq!(read.payload().as_ptr(), ptr);
        read.release().expect("release");
    }
    #[test]
    fn stale_epoch_is_rejected() {
        let mut authority = CapabilityAuthority::new(&[9u8; 32], 1).expect("authority");
        let token = authority.issue(13, RIGHT_PRODUCE);
        authority.rotate(2);
        assert_eq!(
            authority.verify(&token, 13, RIGHT_PRODUCE),
            Err(RingError::CapabilityExpired)
        );
    }
}
