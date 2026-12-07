use crate::CodecError;

pub const MAX_DEPTH: usize = 32;

#[derive(Debug, Clone, Copy)]
pub struct CborWriter {
    // Writer is intentionally backed by a caller-owned Vec; reserve limits are
    // enforced by the handshake encoders before payload construction.
}

impl CborWriter {
    pub fn map(out: &mut Vec<u8>, count: u64) {
        head(out, 5, count);
    }
    pub fn array(out: &mut Vec<u8>, count: u64) {
        head(out, 4, count);
    }
    pub fn uint(out: &mut Vec<u8>, value: u64) {
        head(out, 0, value);
    }
    pub fn bytes(out: &mut Vec<u8>, value: &[u8]) {
        head(out, 2, value.len() as u64);
        out.extend_from_slice(value);
    }
    pub fn text(out: &mut Vec<u8>, value: &str) {
        head(out, 3, value.len() as u64);
        out.extend_from_slice(value.as_bytes());
    }
    pub fn bool(out: &mut Vec<u8>, value: bool) {
        out.push(if value { 0xf5 } else { 0xf4 });
    }
}

fn head(out: &mut Vec<u8>, major: u8, value: u64) {
    debug_assert!(major < 8);
    let prefix = major << 5;
    if value <= 23 {
        out.push(prefix | value as u8);
    } else if value <= u8::MAX as u64 {
        out.extend_from_slice(&[prefix | 24, value as u8]);
    } else if value <= u16::MAX as u64 {
        out.push(prefix | 25);
        out.extend_from_slice(&(value as u16).to_be_bytes());
    } else if value <= u32::MAX as u64 {
        out.push(prefix | 26);
        out.extend_from_slice(&(value as u32).to_be_bytes());
    } else {
        out.push(prefix | 27);
        out.extend_from_slice(&value.to_be_bytes());
    }
}

pub struct CborReader<'a> {
    input: &'a [u8],
    pos: usize,
    depth: usize,
}

impl<'a> CborReader<'a> {
    pub fn new(input: &'a [u8]) -> Self {
        Self {
            input,
            pos: 0,
            depth: 0,
        }
    }
    pub fn remaining(&self) -> usize {
        self.input.len().saturating_sub(self.pos)
    }
    pub fn finish(&self) -> Result<(), CodecError> {
        if self.pos == self.input.len() {
            Ok(())
        } else {
            Err(CodecError::CborInvalid)
        }
    }

    fn next(&mut self) -> Result<u8, CodecError> {
        let b = *self.input.get(self.pos).ok_or(CodecError::Truncated)?;
        self.pos += 1;
        Ok(b)
    }
    fn raw(&mut self, len: usize) -> Result<&'a [u8], CodecError> {
        let end = self.pos.checked_add(len).ok_or(CodecError::CborInvalid)?;
        let out = self.input.get(self.pos..end).ok_or(CodecError::Truncated)?;
        self.pos = end;
        Ok(out)
    }
    fn head(&mut self) -> Result<(u8, u64), CodecError> {
        let first = self.next()?;
        let major = first >> 5;
        let ai = first & 0x1f;
        let value = match ai {
            0..=23 => ai as u64,
            24 => self.next()? as u64,
            25 => u16::from_be_bytes(
                self.raw(2)?
                    .try_into()
                    .map_err(|_| CodecError::CborInvalid)?,
            ) as u64,
            26 => u32::from_be_bytes(
                self.raw(4)?
                    .try_into()
                    .map_err(|_| CodecError::CborInvalid)?,
            ) as u64,
            27 => u64::from_be_bytes(
                self.raw(8)?
                    .try_into()
                    .map_err(|_| CodecError::CborInvalid)?,
            ),
            _ => return Err(CodecError::CborInvalid),
        };
        // Canonical encoding: values that fit in a shorter additional-info
        // form must not be encoded using a longer form.
        let noncanonical = (ai == 24 && value < 24)
            || (ai == 25 && value <= u8::MAX as u64)
            || (ai == 26 && value <= u16::MAX as u64)
            || (ai == 27 && value <= u32::MAX as u64);
        if noncanonical {
            return Err(CodecError::CborInvalid);
        }
        Ok((major, value))
    }
    fn enter(&mut self) -> Result<(), CodecError> {
        self.depth += 1;
        if self.depth > MAX_DEPTH {
            Err(CodecError::CborInvalid)
        } else {
            Ok(())
        }
    }
    fn leave(&mut self) {
        self.depth = self.depth.saturating_sub(1);
    }

    pub fn uint(&mut self) -> Result<u64, CodecError> {
        let (major, value) = self.head()?;
        if major == 0 {
            Ok(value)
        } else {
            Err(CodecError::CborInvalid)
        }
    }
    pub fn bytes(&mut self) -> Result<&'a [u8], CodecError> {
        let (major, len) = self.head()?;
        if major != 2 || len > crate::MAX_PAYLOAD_BYTES as u64 {
            return Err(CodecError::CborInvalid);
        }
        self.raw(len as usize)
    }
    pub fn text(&mut self) -> Result<&'a str, CodecError> {
        let (major, len) = self.head()?;
        if major != 3 || len > crate::MAX_PAYLOAD_BYTES as u64 {
            return Err(CodecError::CborInvalid);
        }
        std::str::from_utf8(self.raw(len as usize)?).map_err(|_| CodecError::CborInvalid)
    }
    pub fn map_len(&mut self) -> Result<u64, CodecError> {
        let (major, len) = self.head()?;
        if major != 5 || len > 512 {
            return Err(CodecError::CborInvalid);
        }
        self.enter()?;
        Ok(len)
    }
    pub fn array_len(&mut self) -> Result<u64, CodecError> {
        let (major, len) = self.head()?;
        if major != 4 || len > 4096 {
            return Err(CodecError::CborInvalid);
        }
        self.enter()?;
        Ok(len)
    }
    pub fn end_container(&mut self) {
        self.leave();
    }
    pub fn key(&mut self, previous: Option<u64>) -> Result<u64, CodecError> {
        let key = self.uint()?;
        if previous.is_some_and(|old| key <= old) {
            return Err(CodecError::CborInvalid);
        }
        Ok(key)
    }
    pub fn skip(&mut self) -> Result<(), CodecError> {
        let (major, value) = self.head()?;
        match major {
            0 | 1 => Ok(()),
            2 | 3 => {
                self.raw(value as usize)?;
                Ok(())
            }
            4 | 5 => {
                if value > 4096 {
                    return Err(CodecError::CborInvalid);
                }
                self.enter()?;
                let items = if major == 5 {
                    value.checked_mul(2).ok_or(CodecError::CborInvalid)?
                } else {
                    value
                };
                for _ in 0..items {
                    self.skip()?;
                }
                self.leave();
                Ok(())
            }
            7 if value == 20 || value == 21 => Ok(()),
            _ => Err(CodecError::CborInvalid),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn canonical_uint_and_map_keys() {
        let mut out = Vec::new();
        CborWriter::map(&mut out, 2);
        CborWriter::uint(&mut out, 0);
        CborWriter::uint(&mut out, 1);
        CborWriter::uint(&mut out, 1);
        CborWriter::text(&mut out, "ok");
        let mut r = CborReader::new(&out);
        assert_eq!(r.map_len().expect("map"), 2);
        let k0 = r.key(None).expect("key");
        assert_eq!(k0, 0);
        assert_eq!(r.uint().expect("value"), 1);
        let k1 = r.key(Some(k0)).expect("key");
        assert_eq!(k1, 1);
        assert_eq!(r.text().expect("text"), "ok");
        r.end_container();
        r.finish().expect("finish");
    }

    #[test]
    fn noncanonical_integer_is_rejected() {
        let mut r = CborReader::new(&[0x18, 0x01]);
        assert_eq!(r.uint(), Err(CodecError::CborInvalid));
    }
}
