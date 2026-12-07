use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, Condvar, Mutex};
use std::task::{Context, Poll, Waker};
use std::time::{Duration, Instant};

pub const EVENT_DATA_AVAILABLE: u64 = 1 << 0;
pub const EVENT_SPACE_AVAILABLE: u64 = 1 << 1;
pub const EVENT_CLOSED: u64 = 1 << 2;
pub const EVENT_ERROR: u64 = 1 << 3;

#[derive(Debug)]
struct NotifyState {
    pending: u64,
    next_waiter: u64,
    waiters: Vec<(u64, u64, Waker)>,
}

#[derive(Debug, Clone)]
pub struct Notification {
    state: Arc<(Mutex<NotifyState>, Condvar)>,
}

impl Notification {
    pub fn new() -> Self {
        Self {
            state: Arc::new((
                Mutex::new(NotifyState {
                    pending: 0,
                    next_waiter: 1,
                    waiters: Vec::new(),
                }),
                Condvar::new(),
            )),
        }
    }

    pub fn signal(&self, events: u64) {
        if events == 0 {
            return;
        }
        let (lock, cv) = &*self.state;
        let mut state = lock.lock().expect("notification mutex poisoned");
        state.pending |= events;
        let mut wake = Vec::new();
        state.waiters.retain(|(_, mask, waker)| {
            if events & *mask != 0 {
                wake.push(waker.clone());
                false
            } else {
                true
            }
        });
        cv.notify_all();
        drop(state);
        for waker in wake {
            waker.wake();
        }
    }

    pub fn take(&self, mask: u64) -> u64 {
        let (lock, _) = &*self.state;
        let mut state = lock.lock().expect("notification mutex poisoned");
        let hit = state.pending & mask;
        state.pending &= !hit;
        hit
    }

    pub fn wait_blocking(&self, mask: u64, timeout: Option<Duration>) -> u64 {
        if mask == 0 {
            return 0;
        }
        let (lock, cv) = &*self.state;
        let mut state = lock.lock().expect("notification mutex poisoned");
        let start = Instant::now();
        loop {
            let hit = state.pending & mask;
            if hit != 0 {
                state.pending &= !hit;
                return hit;
            }
            match timeout {
                None => {
                    state = cv.wait(state).expect("notification mutex poisoned");
                }
                Some(limit) => {
                    let elapsed = start.elapsed();
                    if elapsed >= limit {
                        return 0;
                    }
                    let remaining = limit - elapsed;
                    let (next, result) = cv
                        .wait_timeout(state, remaining)
                        .expect("notification mutex poisoned");
                    state = next;
                    if result.timed_out() && state.pending & mask == 0 {
                        return 0;
                    }
                }
            }
        }
    }

    pub fn future(&self, mask: u64) -> NotificationFuture {
        NotificationFuture {
            notification: self.clone(),
            mask,
            waiter_id: None,
        }
    }
}

impl Default for Notification {
    fn default() -> Self {
        Self::new()
    }
}

pub struct NotificationFuture {
    notification: Notification,
    mask: u64,
    waiter_id: Option<u64>,
}

impl Future for NotificationFuture {
    type Output = u64;

    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output> {
        if self.mask == 0 {
            return Poll::Ready(0);
        }
        let notification = self.notification.clone();
        let mask = self.mask;
        let previous_waiter = self.waiter_id;
        let (lock, _) = &*notification.state;
        let mut state = lock.lock().expect("notification mutex poisoned");
        let hit = state.pending & mask;
        if hit != 0 {
            state.pending &= !hit;
            if let Some(id) = previous_waiter {
                state.waiters.retain(|(waiter, _, _)| *waiter != id);
            }
            drop(state);
            self.waiter_id = None;
            return Poll::Ready(hit);
        }
        let id = previous_waiter.unwrap_or_else(|| {
            let id = state.next_waiter;
            state.next_waiter = state.next_waiter.wrapping_add(1).max(1);
            id
        });
        if let Some((_, _, waker)) = state
            .waiters
            .iter_mut()
            .find(|(waiter, _, _)| *waiter == id)
        {
            *waker = cx.waker().clone();
        } else {
            state.waiters.push((id, mask, cx.waker().clone()));
        }
        drop(state);
        self.waiter_id = Some(id);
        Poll::Pending
    }
}

impl Drop for NotificationFuture {
    fn drop(&mut self) {
        if let Some(id) = self.waiter_id {
            let (lock, _) = &*self.notification.state;
            if let Ok(mut state) = lock.lock() {
                state.waiters.retain(|(waiter, _, _)| *waiter != id);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;

    #[test]
    fn blocking_wait_receives_event() {
        let notification = Notification::new();
        let other = notification.clone();
        thread::spawn(move || other.signal(EVENT_DATA_AVAILABLE));
        assert_eq!(
            notification.wait_blocking(EVENT_DATA_AVAILABLE, Some(Duration::from_secs(1))),
            EVENT_DATA_AVAILABLE
        );
    }

    #[test]
    fn unrelated_events_do_not_complete_wait() {
        let notification = Notification::new();
        notification.signal(EVENT_ERROR);
        assert_eq!(notification.take(EVENT_DATA_AVAILABLE), 0);
        assert_eq!(notification.take(EVENT_ERROR), EVENT_ERROR);
    }
}
