//! How an item id is packed into the 8 bytes a vote can carry
//! (spec/TARGETS.md). A codec is exact in both directions: an id that does
//! not come back as it was is refused. The number 0 is no id.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Codec {
    U64,
    Base36U64,
    Base64Url8,
    TidU64,
}

pub(crate) const CODECS: [(&str, Codec); 4] = [("u64", Codec::U64), ("base36-u64", Codec::Base36U64), ("base64url8", Codec::Base64Url8), ("tid-u64", Codec::TidU64)];

const DIGITS: &[u8] = b"0123456789";
const BASE36: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
pub(crate) const BASE64URL: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const SORTABLE32: &[u8] = b"234567abcdefghijklmnopqrstuvwxyz";

/// The digits of `text`; at most 20 of them, so 128 bits always hold the number.
fn read(alphabet: &[u8], text: &str) -> Option<u128> {
    if text.is_empty() || text.len() > 20 {
        return None;
    }
    text.bytes().try_fold(0u128, |n, b| {
        let digit = alphabet.iter().position(|&a| a == b)?;
        Some(n * alphabet.len() as u128 + digit as u128)
    })
}

/// The digits of `n`, filled on the left to `width`.
fn write(alphabet: &[u8], mut n: u128, width: usize) -> String {
    let base = alphabet.len() as u128;
    let mut digits = Vec::new();
    while n > 0 || digits.len() < width {
        digits.push(char::from(alphabet[(n % base) as usize]));
        n /= base;
    }
    digits.iter().rev().collect()
}

impl Codec {
    /// The id of a number, or None when it has none in this codec.
    pub(crate) fn decode(self, n: u64) -> Option<String> {
        let wide = u128::from(n);
        match self {
            _ if n == 0 => None,
            Codec::U64 => Some(write(DIGITS, wide, 1)),
            Codec::Base36U64 => Some(write(BASE36, wide, 1)),
            // 11 characters hold 66 bits: the 8 bytes, then two zero bits.
            Codec::Base64Url8 => Some(write(BASE64URL, wide << 2, 11)),
            // The top bit of the 64 is always zero.
            Codec::TidU64 => (n >> 63 == 0).then(|| write(SORTABLE32, wide, 13)),
        }
    }

    /// The number of an id, or None when it is not exactly the text `decode` gives.
    pub(crate) fn encode(self, id: &str) -> Option<u64> {
        let n = match self {
            Codec::U64 => read(DIGITS, id),
            Codec::Base36U64 => read(BASE36, id),
            Codec::Base64Url8 => read(BASE64URL, id).map(|n| n >> 2),
            Codec::TidU64 => read(SORTABLE32, id),
        };
        let n = u64::try_from(n?).ok()?;
        (self.decode(n).as_deref() == Some(id)).then_some(n)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_in_both_directions() {
        for (codec, id, n) in [
            (Codec::U64, "18446744073709551615", u64::MAX),
            (Codec::U64, "9007199254740993", 9_007_199_254_740_993),
            (Codec::Base36U64, "3w5e11264sgsf", u64::MAX),
            (Codec::Base64Url8, "__________8", u64::MAX),
            (Codec::Base64Url8, "AAAAAAAAAAE", 1),
            (Codec::TidU64, "bzzzzzzzzzzzz", u64::MAX >> 1),
            (Codec::TidU64, "2222222222223", 1),
        ] {
            assert_eq!((codec.encode(id), codec.decode(n).as_deref()), (Some(n), Some(id)), "{codec:?} {id}");
        }
        for n in (0..64).flat_map(|b| [1u64 << b, (1 << b) + 1, u64::MAX >> b]) {
            for (_, codec) in CODECS {
                if let Some(id) = codec.decode(n) {
                    assert_eq!(codec.encode(&id), Some(n), "{codec:?} {id}");
                }
            }
        }
    }

    #[test]
    fn anything_else_is_no_id() {
        for (codec, ids) in [
            (Codec::U64, &["", "0", "042", "+1", "1e3", "18446744073709551616", "100000000000000000000", "\u{0661}", "1 "][..]),
            (Codec::Base36U64, &["0", "0a", "A", "3w5e11264sgsg", "a-b"]),
            (Codec::Base64Url8, &["AAAAAAAAAAA", "__________9", "AAAAAAAAAE", "AAAAAAAAAAAE", "AAAAAAAAAA="]),
            (Codec::TidU64, &["2222222222222", "c222222222222", "222222222222", "2222222222221"]),
        ] {
            for id in ids {
                assert_eq!(codec.encode(id), None, "{codec:?} {id}");
            }
        }
        assert!(CODECS.iter().all(|(_, c)| c.decode(0).is_none()));
        assert_eq!(Codec::TidU64.decode(1 << 63), None);
    }
}
