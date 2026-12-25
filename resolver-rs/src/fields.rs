//! The JSON object some sites keep in an attribute of their page, as
//! base64url (spec/DEFINITION.md, "An id that only the page has"). Written by
//! hand: JSON readers differ on repeated keys, large numbers and spaces, and
//! every resolver must read the same thing. What is not a flat object of
//! plain values is not read at all.
use crate::codecs::BASE64URL;

const FIELDS_MAX: usize = 32;
const SAFE_INTEGER_MAX: u64 = (1 << 53) - 1;

/// The text behind base64url without padding; None unless all of it is printable ASCII without a back-slash.
fn decode(text: &str) -> Option<String> {
    let mut out = String::new();
    let (mut bits, mut held) = (0u32, 0u32);
    for b in text.bytes() {
        bits = bits << 6 | BASE64URL.iter().position(|&a| a == b)? as u32;
        held += 6;
        if held < 8 {
            continue;
        }
        held -= 8;
        let byte = (bits >> held) as u8;
        if !(0x20..=0x7e).contains(&byte) || byte == b'\\' {
            return None;
        }
        out.push(char::from(byte));
        bits &= (1 << held) - 1;
    }
    // A character too many, or bits that no byte holds: not what an encoder writes.
    (held < 6 && bits == 0).then_some(out)
}

/// "text" at the start of `json`: the text, and what follows it.
fn quoted(json: &str) -> Option<(&str, &str)> {
    json.strip_prefix('"')?.split_once('"')
}

/// A whole number as JSON writes it.
fn is_whole(word: &str) -> bool {
    let digits = word.strip_prefix('-').unwrap_or(word);
    !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit()) && (digits == "0" || !digits.starts_with('0'))
}

/// The whole number in the field `wanted`, as it is written; None when the attribute is not such an object.
pub(crate) fn read_field(attribute: &str, wanted: &str) -> Option<String> {
    let json = decode(attribute)?;
    let mut rest = json.strip_prefix('{')?;
    let mut names: Vec<&str> = Vec::new();
    let mut found = None;
    loop {
        let (name, after) = quoted(rest)?;
        if names.contains(&name) || names.len() == FIELDS_MAX {
            return None;
        }
        names.push(name);
        let value = after.strip_prefix(':')?;
        rest = if value.starts_with('"') {
            quoted(value)?.1
        } else {
            let (word, after) = value.split_at(value.find([',', '}']).unwrap_or(value.len()));
            if !matches!(word, "true" | "false" | "null") {
                if !is_whole(word) {
                    return None;
                }
                let safe = word.trim_start_matches('-').parse().is_ok_and(|n: u64| n <= SAFE_INTEGER_MAX);
                if safe && name == wanted {
                    found = Some(word.to_owned());
                }
            }
            after
        };
        match rest.strip_prefix(',') {
            Some(next) => rest = next,
            None => return if rest == "}" { found } else { None },
        }
    }
}
