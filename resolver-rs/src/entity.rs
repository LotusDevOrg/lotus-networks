//! Votes on a website or on anything with a Wikidata item: the key of an
//! address, and its id on the chain (spec/ENTITIES.md). Not a network of
//! networks/: these rules are the same for every site.
use crate::{
    address::{is_label, Link, Location},
    Definitions, Target,
};

/// Why a text is not a key of an entity.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum KeyProblem {
    /// More than 200 bytes.
    TooLong,
    /// Nothing known stands in front of the first ":".
    Scheme,
    /// A character that is not printable ASCII, or a value that is not written as the scheme wants it.
    Syntax,
    /// A number with a wrong check digit.
    CheckDigit,
}

/// What the key of an address names.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EntityScheme {
    /// A Wikidata item.
    Wd,
    /// A website, by its host.
    Dns,
}

/// The key of an address.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EntityKey {
    /// Such as "wd:Q243" or "dns:example.com".
    pub key: String,
    /// The part of the key in front of the ":".
    pub scheme: EntityScheme,
    /// The address is one page of the site, and the vote would count for the whole site: ask before.
    pub page: bool,
}

const KEY_MAX: usize = 200;
const LETTERS: &[u8; 32] = b"abcdefghijklmnopqrstuvwxyz234567";
const WIKIDATA: [&str; 3] = ["www.wikidata.org", "m.wikidata.org", "wikidata.org"];

fn all_digits(text: &str) -> bool {
    text.bytes().all(|b| b.is_ascii_digit())
}
fn is_item(text: &str) -> bool {
    text.strip_prefix('Q').is_some_and(|n| all_digits(n) && !n.starts_with('0') && (1..=19).contains(&n.len()))
}
fn is_host(host: &str) -> bool {
    let (_, last) = host.rsplit_once('.').unwrap_or(("", "0")); // one name alone is no host
    host.len() <= 253 && !all_digits(last) && host.split('.').all(|label| label.len() <= 63 && is_label(label))
}
/// "<id of the owner>:<words with dashes>". An id has 26 letters for 128 bits, so the last two of its 130 are zero.
fn is_collection(value: &str) -> bool {
    value.split_once(':').is_some_and(|(owner, name)| {
        let id = owner.len() == 26 && owner.bytes().all(|b| LETTERS.contains(&b)) && owner.ends_with(['a', 'e', 'i', 'm', 'q', 'u', 'y', '4']);
        id && name.len() <= 64 && name.split('-').all(is_label)
    })
}
/// From the right, every second digit doubled, the digits of the results added.
fn luhn(digits: &str) -> bool {
    let sum: u32 = digits.bytes().map(|b| u32::from(b - b'0')).rev().enumerate().map(|(i, d)| if i % 2 == 0 { d } else { d / 5 + d * 2 % 10 }).sum();
    sum % 10 == 0
}
/// The establishments of La Poste have numbers with a rule of their own.
fn is_siret(digits: &str) -> bool {
    if digits.starts_with("356000000") {
        digits.bytes().map(|b| u32::from(b - b'0')).sum::<u32>() % 5 == 0
    } else {
        luhn(digits)
    }
}

/// Whether a text is a key of an entity, and why not.
pub fn check_key(key: &str) -> Result<(), KeyProblem> {
    let when = |right: bool, problem: KeyProblem| if right { Ok(()) } else { Err(problem) };
    when(key.len() <= KEY_MAX, KeyProblem::TooLong)?;
    when(key.bytes().all(|b| b.is_ascii_graphic()), KeyProblem::Syntax)?;
    let (scheme, value) = key.split_once(':').ok_or(KeyProblem::Scheme)?;
    match scheme {
        "wd" => when(is_item(value), KeyProblem::Syntax),
        "dns" => when(is_host(value), KeyProblem::Syntax),
        "coll" => when(is_collection(value), KeyProblem::Syntax),
        "fr-siren" | "fr-siret" => {
            let siren = scheme == "fr-siren";
            when(all_digits(value) && value.len() == if siren { 9 } else { 14 }, KeyProblem::Syntax)?;
            when(if siren { luhn(value) } else { is_siret(value) }, KeyProblem::CheckDigit)
        }
        _ => Err(KeyProblem::Scheme),
    }
}

/// The constants of SHA-256: of the square roots of the first 8 primes, and of the cube roots of the first 64.
const START: [u32; 8] = [
    0x6a09_e667, 0xbb67_ae85, 0x3c6e_f372, 0xa54f_f53a, 0x510e_527f, 0x9b05_688c, 0x1f83_d9ab, 0x5be0_cd19,
];
const ROUND: [u32; 64] = [
    0x428a_2f98, 0x7137_4491, 0xb5c0_fbcf, 0xe9b5_dba5, 0x3956_c25b, 0x59f1_11f1, 0x923f_82a4, 0xab1c_5ed5,
    0xd807_aa98, 0x1283_5b01, 0x2431_85be, 0x550c_7dc3, 0x72be_5d74, 0x80de_b1fe, 0x9bdc_06a7, 0xc19b_f174,
    0xe49b_69c1, 0xefbe_4786, 0x0fc1_9dc6, 0x240c_a1cc, 0x2de9_2c6f, 0x4a74_84aa, 0x5cb0_a9dc, 0x76f9_88da,
    0x983e_5152, 0xa831_c66d, 0xb003_27c8, 0xbf59_7fc7, 0xc6e0_0bf3, 0xd5a7_9147, 0x06ca_6351, 0x1429_2967,
    0x27b7_0a85, 0x2e1b_2138, 0x4d2c_6dfc, 0x5338_0d13, 0x650a_7354, 0x766a_0abb, 0x81c2_c92e, 0x9272_2c85,
    0xa2bf_e8a1, 0xa81a_664b, 0xc24b_8b70, 0xc76c_51a3, 0xd192_e819, 0xd699_0624, 0xf40e_3585, 0x106a_a070,
    0x19a4_c116, 0x1e37_6c08, 0x2748_774c, 0x34b0_bcb5, 0x391c_0cb3, 0x4ed8_aa4a, 0x5b9c_ca4f, 0x682e_6ff3,
    0x748f_82ee, 0x78a5_636f, 0x84c8_7814, 0x8cc7_0208, 0x90be_fffa, 0xa450_6ceb, 0xbef9_a3f7, 0xc671_78f2,
];

/// SHA-256 (FIPS 180-4).
fn sha256(text: &[u8]) -> Vec<u8> {
    let mut bytes = text.to_vec();
    bytes.push(0x80);
    while bytes.len() % 64 != 56 {
        bytes.push(0);
    }
    bytes.extend((text.len() as u64 * 8).to_be_bytes());
    let mut state = START;
    for block in bytes.chunks(64) {
        let mut w = [0_u32; 64];
        for (word, four) in w.iter_mut().zip(block.chunks(4)) {
            *word = four.iter().fold(0, |n, b| (n << 8) | u32::from(*b));
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = state;
        for (word, constant) in w.iter().zip(ROUND) {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let t1 = h.wrapping_add(s1).wrapping_add((e & f) ^ (!e & g)).wrapping_add(constant).wrapping_add(*word);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let t2 = s0.wrapping_add((a & b) ^ (a & c) ^ (b & c));
            (h, g, f, e, d, c, b, a) = (g, f, e, d.wrapping_add(t1), c, b, a, t1.wrapping_add(t2));
        }
        for (sum, x) in state.iter_mut().zip([a, b, c, d, e, f, g, h]) {
            *sum = sum.wrapping_add(x);
        }
    }
    state.iter().flat_map(|x| x.to_be_bytes()).collect()
}

/// The id of an entity on the chain, 26 letters; None when `key` is not a key.
pub fn entity_id(key: &str) -> Option<String> {
    check_key(key).ok()?;
    let digest = sha256(format!("lotus-entity-v1\0{key}").as_bytes());
    let bits: Vec<u8> = digest.iter().take(16).flat_map(|byte| (0..8).rev().map(move |i| (byte >> i) & 1)).collect();
    // Five bits a letter; the last one has three bits and two zeros.
    Some(bits.chunks(5).map(|five| char::from(LETTERS[(0..5).fold(0, |n, i| n * 2 + usize::from(five.get(i).copied().unwrap_or(0)))])).collect())
}

/// The item of an address of Wikidata, from what follows its host. Wikidata has no page behind one more slash.
fn item_of(rest: &str) -> Option<&str> {
    let path = rest.split(['?', '#']).next()?;
    ["/wiki/", "/entity/", "/wiki/Special:EntityPage/"].into_iter().find_map(|start| path.strip_prefix(start).filter(|item| is_item(item)))
}

/// A host without one "www." in front, when two names or more stay.
fn site_of(host: &str) -> &str {
    host.strip_prefix("www.").filter(|rest| rest.contains('.')).unwrap_or(host)
}
/// Whether `host` is `site` or under it.
fn is_on(host: &str, site: &str) -> bool {
    host.strip_suffix(site).is_some_and(|before| before.is_empty() || before.ends_with('.'))
}

impl Definitions {
    /// The key of an address: the item of an address of Wikidata, or the host
    /// of any other one. An address of Wikidata that is no item has none, and
    /// neither has a host of a network or one under it: `https://m.x.com/...`
    /// may show a post, and a vote on the site is not a vote on the post.
    pub fn entity_key(&self, address: &str) -> Option<EntityKey> {
        let link = Link::read(address)?;
        let host = link.host.as_str();
        if self.networks().flat_map(|n| &n.hosts).any(|h| is_on(host, site_of(h))) {
            return None;
        }
        if WIKIDATA.contains(&host) {
            let item = item_of(link.rest).filter(|_| Location::read(link.rest).is_some_and(|at| at.only("uselang")))?;
            return Some(EntityKey { key: format!("wd:{item}"), scheme: EntityScheme::Wd, page: false });
        }
        // A last name that starts with a digit is a part of an IP address, "0x1" included.
        let named = host.rsplit('.').next().is_some_and(|last| last.starts_with(|c: char| c.is_ascii_lowercase()));
        let key = format!("dns:{}", site_of(host));
        let page = !["", "/", "?", "#", "/?", "/#", "?#", "/?#"].contains(&link.rest);
        (named && check_key(&key).is_ok()).then_some(EntityKey { key, scheme: EntityScheme::Dns, page })
    }
}

/// The target of a vote on a key; None when it is not one.
pub fn entity_target(key: &str) -> Option<Target> {
    let profile = entity_id(key)?;
    Some(Target { network: "entity".to_owned(), number: Some(6), kind: "entity".to_owned(), profile, post: None, claimed: Vec::new() })
}
