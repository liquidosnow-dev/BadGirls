//! Aligned Protocol 600 Gate 6 Deterministic Verifier (`rust/gate6_verifier.rs`)
//! Supports `--workspace <PATH>` (default `.`), full RFC 8259 JSON (surrogate pairs +
//! control char rejection), RFC 8785 JCS, causal DAG verification, and SHA-256 Merkle root.

use std::collections::{BTreeMap, HashSet};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process;

const SCHEMA_VERSION: &str = "1.0.0";
const TOTAL_PLANES: usize = 6;
const NODES_PER_PLANE: usize = 100;
const TOTAL_NODES: usize = TOTAL_PLANES * NODES_PER_PLANE;

struct Sha256 {
    state: [u32; 8],
    buffer: [u8; 64],
    buffer_len: usize,
    total_bits: u64,
}

impl Sha256 {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];

    fn new() -> Self {
        Self {
            state: [
                0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
                0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
            ],
            buffer: [0u8; 64],
            buffer_len: 0,
            total_bits: 0,
        }
    }

    fn update(&mut self, data: &[u8]) {
        self.total_bits = self.total_bits.wrapping_add((data.len() as u64) * 8);
        let mut offset = 0;
        if self.buffer_len > 0 {
            let needed = 64 - self.buffer_len;
            if data.len() < needed {
                self.buffer[self.buffer_len..self.buffer_len + data.len()].copy_from_slice(data);
                self.buffer_len += data.len();
                return;
            }
            self.buffer[self.buffer_len..64].copy_from_slice(&data[..needed]);
            let block = self.buffer;
            self.compress(&block);
            self.buffer_len = 0;
            offset = needed;
        }
        while offset + 64 <= data.len() {
            let mut block = [0u8; 64];
            block.copy_from_slice(&data[offset..offset + 64]);
            self.compress(&block);
            offset += 64;
        }
        if offset < data.len() {
            let rem = data.len() - offset;
            self.buffer[..rem].copy_from_slice(&data[offset..]);
            self.buffer_len = rem;
        }
    }

    fn compress(&mut self, block: &[u8; 64]) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                block[i * 4], block[i * 4 + 1], block[i * 4 + 2], block[i * 4 + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = self.state;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let t1 = h.wrapping_add(s1).wrapping_add(ch).wrapping_add(Self::K[i]).wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let t2 = s0.wrapping_add(maj);
            h = g; g = f; f = e; e = d.wrapping_add(t1);
            d = c; c = b; b = a; a = t1.wrapping_add(t2);
        }
        self.state[0] = self.state[0].wrapping_add(a);
        self.state[1] = self.state[1].wrapping_add(b);
        self.state[2] = self.state[2].wrapping_add(c);
        self.state[3] = self.state[3].wrapping_add(d);
        self.state[4] = self.state[4].wrapping_add(e);
        self.state[5] = self.state[5].wrapping_add(f);
        self.state[6] = self.state[6].wrapping_add(g);
        self.state[7] = self.state[7].wrapping_add(h);
    }

    fn finalize(mut self) -> [u8; 32] {
        let mut pad = [0u8; 64];
        pad[0] = 0x80;
        let pad_len = if self.buffer_len < 56 { 56 - self.buffer_len } else { 120 - self.buffer_len };
        let bits = self.total_bits;
        self.update(&pad[..pad_len]);
        self.update(&bits.to_be_bytes());
        let mut out = [0u8; 32];
        for (i, w) in self.state.iter().enumerate() {
            out[i * 4..i * 4 + 4].copy_from_slice(&w.to_be_bytes());
        }
        out
    }

    fn digest(data: &[u8]) -> [u8; 32] {
        let mut h = Self::new();
        h.update(data);
        h.finalize()
    }
}

fn to_hex(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut s = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        s.push(HEX[(b >> 4) as usize] as char);
        s.push(HEX[(b & 0x0f) as usize] as char);
    }
    s
}

fn from_hex_32(hex: &str) -> Result<[u8; 32], String> {
    if hex.len() != 64 {
        return Err(format!("Expected 64-char hex digest, got {}", hex.len()));
    }
    let mut out = [0u8; 32];
    let b = hex.as_bytes();
    for i in 0..32 {
        let hi = match b[i * 2] {
            b'0'..=b'9' => b[i * 2] - b'0',
            b'a'..=b'f' => b[i * 2] - b'a' + 10,
            x => return Err(format!("Invalid hex byte 0x{:02x}", x)),
        };
        let lo = match b[i * 2 + 1] {
            b'0'..=b'9' => b[i * 2 + 1] - b'0',
            b'a'..=b'f' => b[i * 2 + 1] - b'a' + 10,
            x => return Err(format!("Invalid hex byte 0x{:02x}", x)),
        };
        out[i] = (hi << 4) | lo;
    }
    Ok(out)
}

#[derive(Clone, Debug)]
enum JsonVal {
    Null,
    Bool(bool),
    Int(i64),
    Float(f64),
    Str(String),
    Arr(Vec<JsonVal>),
    Obj(BTreeMap<String, JsonVal>),
}

impl JsonVal {
    fn as_obj(&self) -> Option<&BTreeMap<String, JsonVal>> {
        if let JsonVal::Obj(m) = self { Some(m) } else { None }
    }
    fn as_arr(&self) -> Option<&Vec<JsonVal>> {
        if let JsonVal::Arr(a) = self { Some(a) } else { None }
    }
    fn as_str(&self) -> Option<&str> {
        if let JsonVal::Str(s) = self { Some(s.as_str()) } else { None }
    }
    fn as_int(&self) -> Option<i64> {
        if let JsonVal::Int(n) = self { Some(*n) } else { None }
    }

    fn to_jcs_bytes(&self) -> Vec<u8> {
        let mut out = Vec::new();
        self.write_jcs(&mut out);
        out
    }

    fn write_jcs(&self, out: &mut Vec<u8>) {
        match self {
            JsonVal::Null => out.extend_from_slice(b"null"),
            JsonVal::Bool(true) => out.extend_from_slice(b"true"),
            JsonVal::Bool(false) => out.extend_from_slice(b"false"),
            JsonVal::Int(n) => out.extend_from_slice(n.to_string().as_bytes()),
            JsonVal::Float(f) => {
                let v = if *f == 0.0 { 0.0 } else { *f };
                out.extend_from_slice(v.to_string().as_bytes());
            }
            JsonVal::Str(s) => write_jcs_string(s, out),
            JsonVal::Arr(items) => {
                out.push(b'[');
                for (i, item) in items.iter().enumerate() {
                    if i > 0 { out.push(b','); }
                    item.write_jcs(out);
                }
                out.push(b']');
            }
            JsonVal::Obj(map) => {
                let mut entries: Vec<(&String, &JsonVal)> = map.iter().collect();
                entries.sort_by(|(a, _), (b, _)| a.encode_utf16().cmp(b.encode_utf16()));
                out.push(b'{');
                for (i, (k, v)) in entries.iter().enumerate() {
                    if i > 0 { out.push(b','); }
                    write_jcs_string(k, out);
                    out.push(b':');
                    v.write_jcs(out);
                }
                out.push(b'}');
            }
        }
    }
}

fn write_jcs_string(s: &str, out: &mut Vec<u8>) {
    out.push(b'"');
    for ch in s.chars() {
        match ch {
            '"' => out.extend_from_slice(b"\\\""),
            '\\' => out.extend_from_slice(b"\\\\"),
            '\u{0008}' => out.extend_from_slice(b"\\b"),
            '\u{0009}' => out.extend_from_slice(b"\\t"),
            '\u{000A}' => out.extend_from_slice(b"\\n"),
            '\u{000C}' => out.extend_from_slice(b"\\f"),
            '\u{000D}' => out.extend_from_slice(b"\\r"),
            c if (c as u32) < 0x20 => {
                out.extend_from_slice(format!("\\u{:04x}", c as u32).as_bytes());
            }
            c => {
                let mut buf = [0u8; 4];
                out.extend_from_slice(c.encode_utf8(&mut buf).as_bytes());
            }
        }
    }
    out.push(b'"');
}

struct JsonParser<'a> {
    src: &'a [u8],
    pos: usize,
}

impl<'a> JsonParser<'a> {
    fn parse(input: &'a str) -> Result<JsonVal, String> {
        let mut p = Self { src: input.as_bytes(), pos: 0 };
        let val = p.parse_value()?;
        p.skip_ws();
        if p.pos != p.src.len() {
            return Err(format!("Trailing bytes at {}", p.pos));
        }
        Ok(val)
    }

    fn skip_ws(&mut self) {
        while self.pos < self.src.len() && matches!(self.src[self.pos], b' ' | b'\t' | b'\n' | b'\r') {
            self.pos += 1;
        }
    }

    fn parse_value(&mut self) -> Result<JsonVal, String> {
        self.skip_ws();
        if self.pos >= self.src.len() { return Err("Unexpected EOF".into()); }
        match self.src[self.pos] {
            b'{' => self.parse_object(),
            b'[' => self.parse_array(),
            b'"' => Ok(JsonVal::Str(self.parse_string()?)),
            b't' => self.expect_lit(b"true", JsonVal::Bool(true)),
            b'f' => self.expect_lit(b"false", JsonVal::Bool(false)),
            b'n' => self.expect_lit(b"null", JsonVal::Null),
            b'-' | b'0'..=b'9' => self.parse_number(),
            c => Err(format!("Unexpected byte 0x{:02x} at {}", c, self.pos)),
        }
    }

    fn expect_lit(&mut self, lit: &[u8], val: JsonVal) -> Result<JsonVal, String> {
        if self.src.get(self.pos..self.pos + lit.len()) == Some(lit) {
            self.pos += lit.len();
            Ok(val)
        } else {
            Err(format!("Invalid literal at {}", self.pos))
        }
    }

    fn parse_number(&mut self) -> Result<JsonVal, String> {
        let start = self.pos;
        let mut is_float = false;
        if self.src[self.pos] == b'-' { self.pos += 1; }
        while self.pos < self.src.len() && self.src[self.pos].is_ascii_digit() { self.pos += 1; }
        if self.pos < self.src.len() && self.src[self.pos] == b'.' {
            is_float = true;
            self.pos += 1;
            while self.pos < self.src.len() && self.src[self.pos].is_ascii_digit() { self.pos += 1; }
        }
        if self.pos < self.src.len() && matches!(self.src[self.pos], b'e' | b'E') {
            is_float = true;
            self.pos += 1;
            if self.pos < self.src.len() && matches!(self.src[self.pos], b'+' | b'-') { self.pos += 1; }
            while self.pos < self.src.len() && self.src[self.pos].is_ascii_digit() { self.pos += 1; }
        }
        let s = std::str::from_utf8(&self.src[start..self.pos]).map_err(|e| e.to_string())?;
        if is_float {
            s.parse::<f64>().map(JsonVal::Float).map_err(|e| e.to_string())
        } else {
            s.parse::<i64>().map(JsonVal::Int).map_err(|e| e.to_string())
        }
    }

    fn read_u16_hex(&mut self) -> Result<u16, String> {
        if self.pos + 4 > self.src.len() { return Err("Incomplete \\u escape".into()); }
        let hex = std::str::from_utf8(&self.src[self.pos..self.pos + 4]).map_err(|e| e.to_string())?;
        let val = u16::from_str_radix(hex, 16).map_err(|e| e.to_string())?;
        self.pos += 4;
        Ok(val)
    }

    fn parse_string(&mut self) -> Result<String, String> {
        if self.src[self.pos] != b'"' { return Err("Expected '\"'".into()); }
        self.pos += 1;
        let mut out = String::new();
        while self.pos < self.src.len() {
            let b = self.src[self.pos];
            self.pos += 1;
            if b == b'"' { return Ok(out); }
            if b < 0x20 {
                return Err(format!("Unescaped control byte 0x{:02x} in JSON string", b));
            }
            if b == b'\\' {
                if self.pos >= self.src.len() { return Err("Unterminated escape".into()); }
                let esc = self.src[self.pos];
                self.pos += 1;
                match esc {
                    b'"' => out.push('"'),
                    b'\\' => out.push('\\'),
                    b'/' => out.push('/'),
                    b'b' => out.push('\u{0008}'),
                    b'f' => out.push('\u{000C}'),
                    b'n' => out.push('\n'),
                    b'r' => out.push('\r'),
                    b't' => out.push('\t'),
                    b'u' => {
                        let u1 = self.read_u16_hex()?;
                        if (0xD800..=0xDBFF).contains(&u1) {
                            if self.src.get(self.pos..self.pos + 2) != Some(b"\\u") {
                                return Err("Unpaired high UTF-16 surrogate".into());
                            }
                            self.pos += 2;
                            let u2 = self.read_u16_hex()?;
                            if !(0xDC00..=0xDFFF).contains(&u2) {
                                return Err("Invalid low UTF-16 surrogate".into());
                            }
                            let cp = 0x10000 + (((u1 as u32 - 0xD800) << 10) | (u2 as u32 - 0xDC00));
                            out.push(char::from_u32(cp).ok_or("Invalid surrogate codepoint")?);
                        } else if (0xDC00..=0xDFFF).contains(&u1) {
                            return Err("Unpaired low UTF-16 surrogate".into());
                        } else {
                            out.push(char::from_u32(u1 as u32).ok_or("Invalid scalar")?);
                        }
                    }
                    _ => return Err(format!("Invalid escape \\{}", esc as char)),
                }
            } else {
                let start = self.pos - 1;
                while self.pos < self.src.len() && (self.src[self.pos] & 0b1100_0000) == 0b1000_0000 {
                    self.pos += 1;
                }
                let slice = std::str::from_utf8(&self.src[start..self.pos]).map_err(|e| e.to_string())?;
                out.push_str(slice);
            }
        }
        Err("Unterminated string".into())
    }

    fn parse_array(&mut self) -> Result<JsonVal, String> {
        self.pos += 1;
        let mut items = Vec::new();
        self.skip_ws();
        if self.pos < self.src.len() && self.src[self.pos] == b']' {
            self.pos += 1;
            return Ok(JsonVal::Arr(items));
        }
        loop {
            items.push(self.parse_value()?);
            self.skip_ws();
            if self.pos >= self.src.len() { return Err("Unterminated array".into()); }
            match self.src[self.pos] {
                b',' => self.pos += 1,
                b']' => { self.pos += 1; return Ok(JsonVal::Arr(items)); }
                _ => return Err("Expected ',' or ']'".into()),
            }
        }
    }

    fn parse_object(&mut self) -> Result<JsonVal, String> {
        self.pos += 1;
        let mut map = BTreeMap::new();
        self.skip_ws();
        if self.pos < self.src.len() && self.src[self.pos] == b'}' {
            self.pos += 1;
            return Ok(JsonVal::Obj(map));
        }
        loop {
            self.skip_ws();
            let key = self.parse_string()?;
            self.skip_ws();
            if self.pos >= self.src.len() || self.src[self.pos] != b':' {
                return Err(format!("Expected ':' after '{}'", key));
            }
            self.pos += 1;
            let val = self.parse_value()?;
            if map.insert(key.clone(), val).is_some() {
                return Err(format!("Duplicate JSON key '{}'", key));
            }
            self.skip_ws();
            if self.pos >= self.src.len() { return Err("Unterminated object".into()); }
            match self.src[self.pos] {
                b',' => self.pos += 1,
                b'}' => { self.pos += 1; return Ok(JsonVal::Obj(map)); }
                _ => return Err("Expected ',' or '}'".into()),
            }
        }
    }
}

fn compute_leaf_digest(node_map: &BTreeMap<String, JsonVal>) -> [u8; 32] {
    let mut stripped = node_map.clone();
    stripped.remove("leaf_digest");
    let jcs = JsonVal::Obj(stripped).to_jcs_bytes();
    let mut h = Sha256::new();
    h.update(&[0x00]);
    h.update(&jcs);
    h.finalize()
}

fn compute_merkle_root(leaves: &[[u8; 32]]) -> Result<[u8; 32], String> {
    if leaves.is_empty() { return Err("Empty leaf set".into()); }
    let mut level = leaves.to_vec();
    while level.len() > 1 {
        let mut next = Vec::with_capacity((level.len() + 1) / 2);
        let mut i = 0;
        while i < level.len() {
            let left = &level[i];
            let right = if i + 1 < level.len() { &level[i + 1] } else { left };
            let mut h = Sha256::new();
            h.update(&[0x01]);
            h.update(left);
            h.update(right);
            next.push(h.finalize());
            i += 2;
        }
        level = next;
    }
    Ok(level[0])
}

fn is_valid_node_id(id: &str) -> bool {
    let b = id.as_bytes();
    b.len() == 9
        && &b[0..6] == b"P600-N"
        && (b'0'..=b'5').contains(&b[6])
        && b[7].is_ascii_digit()
        && b[8].is_ascii_digit()
}

fn validate_node_structure(node: &BTreeMap<String, JsonVal>, expected_idx: usize) -> Result<Vec<String>, String> {
    const REQUIRED_TOP: &[&str] = &[
        "depends_on", "fsm_stage", "invariant_spec", "leaf_digest", "node_id",
        "node_index", "plane_id", "plane_name", "schema_version", "title", "verification_vector",
    ];
    if node.len() != REQUIRED_TOP.len() || !REQUIRED_TOP.iter().all(|k| node.contains_key(*k)) {
        return Err(format!("Top-level key mismatch at index {}", expected_idx));
    }
    if node["schema_version"].as_str() != Some(SCHEMA_VERSION) {
        return Err(format!("Schema version drift at index {}", expected_idx));
    }
    if node["node_index"].as_int() != Some(expected_idx as i64) {
        return Err(format!("node_index mismatch at {}", expected_idx));
    }
    let expected_id = format!("P600-N{:03}", expected_idx);
    let node_id = node["node_id"].as_str().ok_or("node_id not string")?;
    if !is_valid_node_id(node_id) || node_id != expected_id {
        return Err(format!("Invalid node_id '{}'", node_id));
    }
    if node["plane_id"].as_int() != Some((expected_idx / NODES_PER_PLANE) as i64) {
        return Err(format!("Plane ID mismatch in {}", expected_id));
    }
    if node["plane_name"].as_str().map(|s| s.len()).unwrap_or(0) < 4 {
        return Err(format!("Invalid plane_name in {}", expected_id));
    }
    let fsm = node["fsm_stage"].as_str().ok_or("fsm_stage not string")?;
    if !matches!(fsm, "S0" | "S1" | "S2" | "S3" | "S4" | "S5") {
        return Err(format!("Invalid fsm_stage '{}' in {}", fsm, expected_id));
    }
    if node["title"].as_str().map(|s| s.len()).unwrap_or(0) < 8 {
        return Err(format!("Title too short in {}", expected_id));
    }

    let inv = node["invariant_spec"].as_obj().ok_or("invariant_spec not object")?;
    const REQUIRED_INV: &[&str] = &["assertion", "failure_action", "rule_code", "target_component"];
    if inv.len() != REQUIRED_INV.len() || !REQUIRED_INV.iter().all(|k| inv.contains_key(*k)) {
        return Err(format!("Malformed invariant_spec in {}", expected_id));
    }
    let fail_act = inv["failure_action"].as_str().ok_or("failure_action not string")?;
    if !matches!(fail_act, "HALT_AND_ROLLBACK" | "REJECT_FRAME" | "DENY_VDBE_STEP" | "QUARANTINE_SLOT") {
        return Err(format!("Invalid failure_action in {}", expected_id));
    }
    if inv["assertion"].as_str().map(|s| s.len()).unwrap_or(0) < 12
        || inv["rule_code"].as_str().map(|s| s.len()).unwrap_or(0) < 3
        || inv["target_component"].as_str().map(|s| s.len()).unwrap_or(0) < 3
    {
        return Err(format!("Invalid invariant_spec bounds in {}", expected_id));
    }

    let vec_obj = node["verification_vector"].as_obj().ok_or("verification_vector not object")?;
    const REQUIRED_VEC: &[&str] = &["expected_outcome", "input_payload", "max_latency_us"];
    if vec_obj.len() != REQUIRED_VEC.len() || !REQUIRED_VEC.iter().all(|k| vec_obj.contains_key(*k)) {
        return Err(format!("Malformed verification_vector in {}", expected_id));
    }
    if vec_obj["input_payload"].as_str().map(|s| s.len()).unwrap_or(0) < 4
        || vec_obj["expected_outcome"].as_str().map(|s| s.len()).unwrap_or(0) < 4
    {
        return Err(format!("Invalid vector payloads in {}", expected_id));
    }
    let lat = vec_obj["max_latency_us"].as_int().ok_or("max_latency_us not int")?;
    if !(1..=500_000).contains(&lat) {
        return Err(format!("Out-of-bounds max_latency_us in {}", expected_id));
    }

    let deps_arr = node["depends_on"].as_arr().ok_or("depends_on not array")?;
    let mut deps = Vec::with_capacity(deps_arr.len());
    let mut dedup = HashSet::with_capacity(deps_arr.len());
    for item in deps_arr {
        let d = item.as_str().ok_or("depends_on item not string")?;
        if !is_valid_node_id(d) || !dedup.insert(d) {
            return Err(format!("Invalid/duplicate dependency '{}' in {}", d, expected_id));
        }
        deps.push(d.to_string());
    }

    let digest_str = node["leaf_digest"].as_str().ok_or("leaf_digest not string")?;
    from_hex_32(digest_str)?;
    Ok(deps)
}

fn verify_gate_6(workspace: &Path) -> Result<(usize, usize, String, String), String> {
    let base_dir = workspace.join("protocol_600");
    let corpus_dir = base_dir.join("corpus");
    let schema_path = base_dir.join("schemas/node_v1.schema.json");
    let manifest_path = base_dir.join("CORPUS_MANIFEST_V1.json");

    if !base_dir.is_dir() || !manifest_path.is_file() || !schema_path.is_file() {
        return Err(format!("Missing protocol_600 directory, manifest, or schema in {}", workspace.display()));
    }

    let manifest_val = JsonParser::parse(&fs::read_to_string(&manifest_path).map_err(|e| e.to_string())?)?;
    let schema_val = JsonParser::parse(&fs::read_to_string(&schema_path).map_err(|e| e.to_string())?)?;
    let manifest = manifest_val.as_obj().ok_or("Manifest root is not an object")?;

    let expected_schema_hash = to_hex(&Sha256::digest(&schema_val.to_jcs_bytes()));
    let claimed_schema_hash = manifest.get("schema_sha256").and_then(|v| v.as_str()).ok_or("Missing schema_sha256")?;
    if claimed_schema_hash != expected_schema_hash {
        return Err("Schema SHA-256 mismatch".into());
    }

    let manifest_leaves = manifest.get("leaf_digests").and_then(|v| v.as_arr()).ok_or("Missing leaf_digests")?;
    if manifest_leaves.len() != TOTAL_NODES {
        return Err(format!("Manifest leaf_digests length != {}", TOTAL_NODES));
    }

    let corpus_count = fs::read_dir(&corpus_dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .filter(|e| e.file_name().to_str().map(|n| n.starts_with("P600-N") && n.ends_with(".json")).unwrap_or(false))
        .count();
    if corpus_count != TOTAL_NODES {
        return Err(format!("Corpus file count mismatch: expected {}, found {}", TOTAL_NODES, corpus_count));
    }

    let mut seen_ids = HashSet::with_capacity(TOTAL_NODES);
    let mut recomputed_leaves = Vec::with_capacity(TOTAL_NODES);
    let mut total_edges = 0usize;

    for idx in 0..TOTAL_NODES {
        let node_id = format!("P600-N{:03}", idx);
        let node_path = corpus_dir.join(format!("{}.json", node_id));
        let node_val = JsonParser::parse(&fs::read_to_string(&node_path).map_err(|e| e.to_string())?)?;
        let node_obj = node_val.as_obj().ok_or("Node root is not an object")?;

        let deps = validate_node_structure(node_obj, idx)?;
        for dep in deps {
            if !seen_ids.contains(&dep) {
                return Err(format!("Causal DAG violation: {} depends on unseen {}", node_id, dep));
            }
            total_edges += 1;
        }

        let actual_digest = compute_leaf_digest(node_obj);
        let actual_hex = to_hex(&actual_digest);
        if node_obj["leaf_digest"].as_str() != Some(actual_hex.as_str()) {
            return Err(format!("Leaf digest tamper detected in {}", node_id));
        }
        if manifest_leaves[idx].as_str() != Some(actual_hex.as_str()) {
            return Err(format!("Manifest leaf mismatch at {}", node_id));
        }

        seen_ids.insert(node_id);
        recomputed_leaves.push(actual_digest);
    }

    let recomputed_root = to_hex(&compute_merkle_root(&recomputed_leaves)?);
    let claimed_root = manifest.get("merkle_root_sha256").and_then(|v| v.as_str()).ok_or("Missing merkle_root_sha256")?;
    if recomputed_root != claimed_root {
        return Err("Binary Merkle root mismatch".into());
    }

    Ok((recomputed_leaves.len(), total_edges, expected_schema_hash, recomputed_root))
}

fn parse_workspace_arg() -> PathBuf {
    let mut args = env::args().skip(1);
    while let Some(arg) = args.next() {
        if arg == "--workspace" {
            if let Some(p) = args.next() {
                return PathBuf::from(p);
            }
        }
    }
    env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
}

fn main() {
    let workspace = parse_workspace_arg();
    match verify_gate_6(&workspace) {
        Ok((verified_nodes, verified_edges, schema_sha256, merkle_root_sha256)) => {
            println!("{{");
            println!("  \"gate\": \"GATE_6_PROTOCOL_600_CORPUS\",");
            println!("  \"runtime\": \"RUST_STD_ZERO_DEPS\",");
            println!("  \"status\": \"PASS\",");
            println!("  \"verified_nodes\": {},", verified_nodes);
            println!("  \"verified_dag_edges\": {},", verified_edges);
            println!("  \"schema_version\": \"{}\",", SCHEMA_VERSION);
            println!("  \"schema_sha256\": \"{}\",", schema_sha256);
            println!("  \"merkle_root_sha256\": \"{}\"", merkle_root_sha256);
            println!("}}");
            process::exit(0);
        }
        Err(err) => {
            let escaped = err.replace('"', "\\\"");
            eprintln!("{{");
            eprintln!("  \"gate\": \"GATE_6_PROTOCOL_600_CORPUS\",");
            eprintln!("  \"runtime\": \"RUST_STD_ZERO_DEPS\",");
            eprintln!("  \"status\": \"FAIL\",");
            eprintln!("  \"error\": \"{}\"", escaped);
            eprintln!("}}");
            process::exit(1);
        }
    }
}