//! Loading definitions (spec/DEFINITION.md). Everything is checked here: an
//! unknown field, kind, codec or reason refuses the whole definition, and
//! the others keep loading.
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    sync::Arc,
};

use serde_json::{Map, Value};

use crate::{
    address::is_label,
    codecs::CODECS,
    json::read_json,
    template::{can_meet, Chars, Part, Piece, Template},
};

const KINDS: [&str; 5] = ["post", "profile", "message", "video", "channel"];
pub(crate) const NEEDS_LOOKUP: &str = "needs_lookup";
const REASONS: [&str; 4] = ["short_link", "no_author", NEEDS_LOOKUP, "not_an_item"];
const LANGUAGES: [&str; 11] = ["en", "fr", "de", "es", "it", "ru", "zh", "fil", "tl", "ceb", "id"];

/// Kinds that are an item of somebody: without a post, their profile holds the item.
pub(crate) const ITEMS: [&str; 3] = ["post", "message", "video"];

const HOSTS_MAX: usize = 64;
const VARS_MAX: usize = 64;
const NOT_MAX: usize = 256;
const ENTRIES_MAX: usize = 64;
const PATH_MAX: usize = 16;
const QUERY_MAX: usize = 8;
const CHECKS_MAX: usize = 8;
const PROFILE_MAX: usize = 64;
const NAME_MAX: usize = 64;
const LOWER: &str = "abcdefghijklmnopqrstuvwxyz";
const UPPER: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const DIGITS: &str = "0123456789";
/// Beside letters and digits: characters that mean only themselves in an address.
const PLAIN: &str = "-._~@:+";
const PROFILE_TEXT: &str = "-._~@:+/";
const LINK_TEXT: &str = "-._~@:+/?=&";

/// Letters, digits and the characters of `more`.
fn alphabet(more: &str) -> Chars {
    Chars::of(&[LOWER, UPPER, DIGITS, more].concat())
}

/// Characters that show nothing, or change how others are shown: controls,
/// spaces but the plain one, fillers, joiners, variation selectors, tags,
/// private ones.
#[rustfmt::skip]
const INVISIBLE: [(u32, u32); 23] = [
    (0x00, 0x1f), (0x7f, 0xa0), (0xad, 0xad), (0x34f, 0x34f), (0x61c, 0x61c), (0x115f, 0x1160), (0x1680, 0x1680), (0x17b4, 0x17b5), (0x180b, 0x180f),
    (0x2000, 0x200f), (0x2028, 0x202f), (0x205f, 0x206f), (0x2800, 0x2800), (0x3000, 0x3000), (0x3164, 0x3164), (0xd800, 0xf8ff), (0xfe00, 0xfe0f),
    (0xfeff, 0xfeff), (0xffa0, 0xffa0), (0xfff0, 0xffff), (0x1bca0, 0x1bca3), (0x1d173, 0x1d17a), (0xe0000, 0x10ffff),
];

/// Offer a new vote only on a network that is `Active`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// Under review.
    Proposed,
    /// The number is held; votes on test networks only.
    Reserved,
    /// Apps may write votes.
    Active,
    /// Votes stay readable; no new ones.
    Frozen,
}

/// A part of a target that an address may only claim.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Claimed {
    /// The profile.
    Profile,
    /// The post.
    Post,
}

/// The brand name of a network.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Name {
    /// One text for every language.
    One(String),
    /// By language code; all the languages of the format are there.
    ByLanguage(BTreeMap<String, String>),
}

/// What an app may show about a network.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NetworkInfo {
    /// The id of the definition.
    pub id: String,
    /// The brand name.
    pub name: Name,
    /// Whether a vote may be offered.
    pub status: Status,
    /// The number of the network in a vote, once one is assigned.
    pub number: Option<u8>,
    /// The name nodes know the network by, from the release `named_from`.
    pub rank_name: String,
    /// The first node release that knows `rank_name`.
    pub named_from: Option<String>,
    /// The exact hosts, in lower case.
    pub hosts: Vec<String>,
    /// The kinds of its targets.
    pub kinds: Vec<String>,
    /// The attributes an app reads from an element of the network's page; often none.
    pub attributes: Vec<String>,
    /// The definition is not from this repository, so nobody here tried what it says about its site: see [`Definitions::as_written`].
    pub outside: bool,
}

/// Why a definition was left out.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DefinitionError {
    /// Its place in the list given to [`Definitions::load`].
    pub index: usize,
    /// Its id, when it could be read.
    pub id: Option<String>,
    /// The field and what is wrong with it, in English, for authors.
    pub message: String,
}

/// An address shape.
#[derive(Debug)]
pub(crate) struct Shape {
    pub hosts: Vec<String>,
    pub path: Vec<Template>,
    pub query: Vec<(String, Template)>,
    pub more: bool,
}

/// One value of an element of the page, and how it must read.
#[derive(Debug)]
pub(crate) struct Reading {
    pub attr: String,
    /// A field of the JSON object the attribute holds; None for its text.
    pub field: Option<String>,
    pub is: Template,
}

/// How the targets of one kind are written: the same for every address shape of the kind.
#[derive(Debug)]
pub(crate) struct Form {
    pub kind: String,
    pub profile: Template,
    /// A part with a codec.
    pub post: Option<Arc<Part>>,
    pub permalink: Template,
}

#[derive(Debug)]
pub(crate) struct Entry {
    pub shape: Shape,
    /// What the page must say besides the address; empty when the address says it all.
    pub page: Vec<Reading>,
    /// Its place in the forms of the network.
    pub form: usize,
    pub claimed: Vec<Claimed>,
}

#[derive(Debug)]
pub(crate) struct Refusal {
    pub shape: Shape,
    /// Only when one of these parameters is there; empty for always.
    pub params: Vec<String>,
    pub reason: String,
}

#[derive(Debug)]
pub(crate) struct Network {
    pub info: NetworkInfo,
    pub targets: Vec<Entry>,
    pub refuse: Vec<Refusal>,
    pub forms: Vec<Form>,
    /// Every parameter an entry of targets reads: elsewhere, such a parameter is a second id.
    pub params: HashSet<String>,
}

/// Loaded definitions.
#[derive(Debug, Default)]
pub struct Definitions {
    pub(crate) networks: Vec<Network>,
    pub(crate) by_host: HashMap<String, usize>,
}

type Checked<T> = Result<T, String>;

fn fail<T>(at: &str, message: impl std::fmt::Display) -> Checked<T> {
    Err(format!("{at}: {message}"))
}

fn check(ok: bool, at: &str, message: impl std::fmt::Display) -> Checked<()> {
    if ok {
        Ok(())
    } else {
        fail(at, message)
    }
}

fn map<'v>(value: &'v Value, at: &str) -> Checked<&'v Map<String, Value>> {
    value.as_object().ok_or_else(|| format!("{}: must be an object", if at.is_empty() { "definition" } else { at }))
}

/// An object with all of `required`, maybe some of `optional`, and nothing else.
fn object<'v>(value: &'v Value, at: &str, required: &[&str], optional: &[&str]) -> Checked<&'v Map<String, Value>> {
    let o = map(value, at)?;
    let field = |key: &str| if at.is_empty() { key.to_owned() } else { format!("{at}.{key}") };
    if let Some(key) = o.keys().find(|k| !required.contains(&k.as_str()) && !optional.contains(&k.as_str())) {
        return fail(&field(key), "unknown field");
    }
    match required.iter().find(|k| !o.contains_key(**k)) {
        Some(key) => fail(&field(key), "missing"),
        None => Ok(o),
    }
}

fn list<'v>(value: &'v Value, at: &str, max: usize) -> Checked<&'v [Value]> {
    match value.as_array() {
        Some(l) if l.len() > max => fail(at, format_args!("at most {max} entries")),
        Some(l) if !l.is_empty() => Ok(l),
        _ => fail(at, "must be a list with at least one entry"),
    }
}

/// The entries of an object whose keys are free, such as `vars`.
fn entries<'v>(value: &'v Value, at: &str, max: usize) -> Checked<&'v Map<String, Value>> {
    let all = map(value, at)?;
    check(all.len() <= max, at, format_args!("at most {max} entries"))?;
    Ok(all)
}

fn string<'v>(value: &'v Value, at: &str) -> Checked<&'v str> {
    match value.as_str() {
        Some(s) if !s.is_empty() => Ok(s),
        _ => fail(at, "must be a text that is not empty"),
    }
}

fn one_of<'v>(value: &'v Value, at: &str, allowed: &[&str]) -> Checked<&'v str> {
    match value.as_str() {
        Some(s) if allowed.contains(&s) => Ok(s),
        _ => fail(at, format_args!("must be one of {}", allowed.join(", "))),
    }
}

/// 3, 3.0 and 3e0 are one number in JSON.
fn integer(value: &Value, at: &str, min: usize, max: usize) -> Checked<usize> {
    match value.as_f64() {
        Some(n) if n.fract() == 0.0 && n >= min as f64 && n <= max as f64 => Ok(n as usize),
        _ => fail(at, format_args!("must be a whole number from {min} to {max}")),
    }
}

fn lower_or_digit(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
}

/// Lower-case words and digits with single dashes between them.
fn identifier(value: &Value, at: &str) -> Checked<String> {
    let id = string(value, at)?;
    check(id.len() <= 32 && id.split('-').all(lower_or_digit), at, "must be 1 to 32 of a-z and 0-9, with single dashes between words")?;
    Ok(id.to_owned())
}

fn label(value: &Value, at: &str) -> Checked<String> {
    let text = string(value, at)?;
    check(text.chars().count() <= NAME_MAX, at, format_args!("must have at most {NAME_MAX} characters"))?;
    let shown = |c: char| !INVISIBLE.iter().any(|&(from, to)| (from..=to).contains(&u32::from(c)));
    check(text.chars().all(shown), at, "holds an invisible or control character")?;
    check(!text.starts_with(' ') && !text.ends_with(' '), at, "starts or ends with a space")?;
    Ok(text.to_owned())
}

fn brand(value: &Value) -> Checked<Name> {
    if value.is_string() {
        return label(value, "name").map(Name::One);
    }
    let names = object(value, "name", &LANGUAGES, &[])?;
    let read = names.iter().map(|(l, n)| Ok((l.clone(), label(n, &format!("name.{l}"))?)));
    read.collect::<Checked<_>>().map(Name::ByLanguage)
}

fn release(value: &Value, at: &str) -> Checked<Option<String>> {
    if value.is_null() {
        return Ok(None);
    }
    let text = string(value, at)?;
    let number = |n: &str| !n.is_empty() && n.len() <= 4 && n.bytes().all(|b| b.is_ascii_digit()) && (n == "0" || !n.starts_with('0'));
    check(text.split('.').count() == 3 && text.split('.').all(number), at, "must be a release such as \"12.5.0\", or null")?;
    Ok(Some(text.to_owned()))
}

fn host(value: &Value, at: &str) -> Checked<String> {
    let name = string(value, at)?;
    let labels: Vec<&str> = name.split('.').collect();
    let exact = name.len() <= 253 && labels.len() >= 2 && labels.iter().all(|l| l.len() <= 63 && is_label(l));
    check(exact, at, "must be one exact host name in lower case, without a wildcard, a port or a final dot")?;
    check(!labels.iter().any(|l| l.starts_with("xn--")), at, "a host name in another script cannot be used")?;
    check(labels.last().is_some_and(|l| l.starts_with(|c: char| c.is_ascii_lowercase())), at, "must be a name, not a number address")?;
    Ok(name.to_owned())
}

/// The hosts, each once; those of an entry are hosts of the network.
fn host_list(value: &Value, at: &str, known: Option<&[String]>) -> Checked<Vec<String>> {
    let mut hosts = Vec::new();
    for (i, h) in list(value, at, HOSTS_MAX)?.iter().enumerate() {
        let at = format!("{at}.{i}");
        let name = host(h, &at)?;
        check(!hosts.contains(&name), &at, "is there twice")?;
        check(known.is_none_or(|k| k.contains(&name)), &at, "is not one of the hosts of the network")?;
        hosts.push(name);
    }
    Ok(hosts)
}

/// The characters of a class such as "A-Za-z0-9_-".
fn char_class(value: &Value, at: &str) -> Checked<Chars> {
    let text = string(value, at)?;
    if let Some(c) = text.chars().find(|&c| !alphabet(PLAIN).has_char(c)) {
        return fail(at, format_args!("\"{c}\" cannot be used: a class holds A-Z a-z 0-9 - . _ ~ @ : + only"));
    }
    let bytes = text.as_bytes();
    let mut chars = Chars::default();
    let mut i = 0;
    while let Some(&from) = bytes.get(i) {
        let (Some(b'-'), Some(&to)) = (bytes.get(i + 1), bytes.get(i + 2)) else {
            chars = chars.with(from);
            i += 1;
            continue;
        };
        let one_run = [LOWER, UPPER, DIGITS].iter().any(|r| r.as_bytes().contains(&from) && r.as_bytes().contains(&to));
        check(one_run && from < to, at, format_args!("\"{}-{}\" is not a range (a dash that means itself comes last)", char::from(from), char::from(to)))?;
        chars = (from..=to).fold(chars, Chars::with);
        i += 3;
    }
    Ok(chars)
}

fn part(name: &str, value: &Value, at: &str) -> Checked<Part> {
    let good = name.len() <= 32 && name.starts_with(|c: char| c.is_ascii_lowercase()) && name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_');
    check(good, at, "the name of a part is made of a-z, 0-9 and _")?;
    let o = object(value, at, &["chars", "min", "max", "case"], &["prefix", "not", "codec"])?;
    let min = integer(&o["min"], &format!("{at}.min"), 1, PROFILE_MAX)?;
    let mut part = Part {
        name: name.to_owned(),
        chars: char_class(&o["chars"], &format!("{at}.chars"))?,
        min,
        max: integer(&o["max"], &format!("{at}.max"), min, PROFILE_MAX)?,
        lower: one_of(&o["case"], &format!("{at}.case"), &["lower", "exact"])? == "lower",
        prefix: String::new(),
        not: Vec::new(),
        codec: None,
    };
    let has_upper = |text: &str| text.bytes().any(|b| b.is_ascii_uppercase());
    if let Some(p) = o.get("prefix") {
        let at = format!("{at}.prefix");
        let prefix = string(p, &at)?;
        check(prefix.len() <= part.max && part.chars.holds(prefix) && !(part.lower && has_upper(prefix)), &at, "the part could never start with it")?;
        part.prefix = prefix.to_owned();
    }
    if let Some(c) = o.get("codec") {
        let at = format!("{at}.codec");
        let name = one_of(c, &at, &CODECS.map(|(n, _)| n))?;
        let exactly = |n| !part.lower && (part.min, part.max) == (n, n);
        let (fits, rule) = match name {
            "u64" => (part.chars.within(Chars::of(DIGITS)) && part.max <= 20, "digits only, at most 20"),
            "base36-u64" => (part.chars.within(Chars::of(&[LOWER, DIGITS].concat())) && part.lower && part.max <= 13, "0-9 and a-z, \"case\": \"lower\", at most 13"),
            "base64url8" => (exactly(11), "exactly 11 characters, \"case\": \"exact\""),
            _ => (exactly(13), "exactly 13 characters, \"case\": \"exact\""),
        };
        check(fits && part.prefix.is_empty(), &at, format_args!("{name} needs {rule}, and no prefix"))?;
        part.codec = CODECS.iter().find(|(n, _)| *n == name).map(|&(_, c)| c);
    }
    if let Some(words) = o.get("not") {
        let at = format!("{at}.not");
        let mut not = Vec::new();
        for (i, w) in list(words, &at, NOT_MAX)?.iter().enumerate() {
            let at = format!("{at}.{i}");
            let word = string(w, &at)?;
            // A word that can never be met would be a hole nobody sees.
            let met = part.read(word).is_some() || part.read(&word.to_ascii_uppercase()).is_some();
            check(met && !has_upper(word), &at, "must be in lower case and a value the part could have")?;
            not.push(word.to_owned());
        }
        part.not = not;
    }
    Ok(part)
}

type Parts = BTreeMap<String, Arc<Part>>;

fn parts_of<'t>(templates: impl IntoIterator<Item = &'t Template>) -> Vec<&'t Arc<Part>> {
    let part = |p: &'t Piece| match p {
        Piece::Part(part) => Some(part),
        Piece::Text(_) => None,
    };
    templates.into_iter().flatten().filter_map(part).collect()
}

fn holds(parts: &[&Arc<Part>], part: &Part) -> bool {
    parts.iter().any(|p| p.name == part.name)
}

fn twice(parts: &[&Arc<Part>]) -> bool {
    parts.iter().enumerate().any(|(i, p)| holds(&parts[..i], p))
}

fn braces(parts: &[&Arc<Part>]) -> String {
    parts.iter().map(|p| format!("{{{}}}", p.name)).collect::<Vec<_>>().join(" ")
}

/// Read "text{part}text": each part once, and only one way to read a match.
fn template(value: &Value, at: &str, parts: &Parts, allowed: Chars) -> Checked<Template> {
    let mut rest = string(value, at)?;
    let mut pieces: Template = Vec::new();
    while !rest.is_empty() {
        if let Some(open) = rest.strip_prefix('{') {
            let (name, after) = open.split_once('}').unwrap_or((open, ""));
            let Some(part) = parts.get(name).filter(|_| open.contains('}')) else {
                return fail(at, format_args!("\"{{{name}\" does not name a part of vars"));
            };
            check(!matches!(pieces.last(), Some(Piece::Part(_))), at, "two parts need a fixed text between them")?;
            pieces.push(Piece::Part(part.clone()));
            rest = after;
            continue;
        }
        let (fixed, after) = rest.split_at(rest.find('{').unwrap_or(rest.len()));
        if let Some(c) = fixed.chars().find(|&c| !allowed.has_char(c)) {
            return fail(at, format_args!("\"{c}\" cannot be used here"));
        }
        if let (Some(Piece::Part(before)), Some(&first)) = (pieces.last(), fixed.as_bytes().first()) {
            let runs_on = before.chars.has(first) || (before.lower && before.chars.has(first.to_ascii_lowercase()));
            check(!runs_on, at, format_args!("{{{}}} may contain \"{}\", so its end cannot be told", before.name, char::from(first)))?;
        }
        pieces.push(Piece::Text(fixed.to_owned()));
        rest = after;
    }
    check(!twice(&parts_of([&pieces])), at, "names one part twice")?;
    Ok(pieces)
}

fn param_name(name: &str, at: &str) -> Checked<String> {
    check(!name.is_empty() && name.len() <= 32 && alphabet("-._").holds(name), at, "a parameter name is made of A-Z a-z 0-9 - . _")?;
    Ok(name.to_owned())
}

/// The shape of an entry; `query` is that of `targets`, None in `refuse`.
fn shape(o: &Map<String, Value>, query: Option<&Value>, at: &str, hosts: &[String], parts: &Parts) -> Checked<Shape> {
    let path_at = format!("{at}.path");
    let mut path = Vec::new();
    for segment in list(&o["path"], &path_at, PATH_MAX)? {
        check(!matches!(segment.as_str(), Some("." | "..")), &path_at, "a segment cannot be only dots")?;
        path.push(template(segment, &path_at, parts, alphabet(PLAIN))?);
    }
    let mut params = Vec::new();
    if let Some(q) = query {
        let at = format!("{at}.query");
        for (name, value) in entries(q, &at, QUERY_MAX)? {
            params.push((param_name(name, &at)?, template(value, &format!("{at}.{name}"), parts, alphabet(PLAIN))?));
        }
        check(!params.is_empty(), &at, "must name at least one parameter")?;
    }
    check(!twice(&parts_of(path.iter().chain(params.iter().map(|(_, t)| t)))), &path_at, "names one part twice")?;
    check(o.get("more").is_none_or(|m| *m == Value::Bool(true)), &format!("{at}.more"), "must be true, or left out")?;
    let hosts = match o.get("host") {
        Some(h) => host_list(h, &format!("{at}.host"), Some(hosts))?,
        None => hosts.to_vec(),
    };
    Ok(Shape { hosts, path, query: params, more: o.contains_key("more") })
}

fn attribute(value: &Value, at: &str) -> Checked<String> {
    let name = string(value, at)?;
    let ok = name.len() <= 64 && name.strip_prefix("data-").is_some_and(|words| words.split('-').all(lower_or_digit));
    check(ok, at, "must be the name of a data attribute, in lower case, such as \"data-id\"")?;
    Ok(name.to_owned())
}

fn field_name(value: &Value, at: &str) -> Checked<String> {
    let name = string(value, at)?;
    check(name.len() <= 32 && alphabet("_-").holds(name), at, "must be 1 to 32 of A-Z a-z 0-9 _ -")?;
    Ok(name.to_owned())
}

/// `page_id`: the reading that gives the id, then those that tie the element to the address.
fn page_id(value: &Value, at: &str, parts: &Parts) -> Checked<Vec<Reading>> {
    const NO_FIELDS: &str = "an attribute that is plain text has no fields";
    let field = |name: &str| format!("{at}.{name}");
    let o = object(value, at, &["attr", "decode", "is", "checks"], &["field"])?;
    let attr = attribute(&o["attr"], &field("attr"))?;
    let json = one_of(&o["decode"], &field("decode"), &["text", "base64url-json"])? == "base64url-json";
    let id = match (json, o.get("field")) {
        (true, Some(f)) => Some(field_name(f, &field("field"))?),
        (true, None) => return fail(&field("field"), "missing: which field of the object holds the id"),
        (false, Some(_)) => return fail(&field("field"), NO_FIELDS),
        (false, None) => None,
    };
    let is = |v: &Value, at: &str| template(v, at, parts, alphabet(PROFILE_TEXT));
    let mut readings = vec![Reading { attr: attr.clone(), field: id, is: is(&o["is"], &field("is"))? }];

    for (i, entry) in list(&o["checks"], &field("checks"), CHECKS_MAX)?.iter().enumerate() {
        let at = format!("{at}.checks.{i}");
        let c = object(entry, &at, &["is"], &["attr", "field"])?;
        let (source, name, field) = match (c.get("attr"), c.get("field")) {
            (Some(a), None) => {
                let at = format!("{at}.attr");
                let other = attribute(a, &at)?;
                check(other != attr, &at, "is the attribute of the id already")?;
                (at, other, None)
            }
            (None, Some(f)) => {
                let at = format!("{at}.field");
                let field = field_name(f, &at)?;
                check(json, &at, NO_FIELDS)?;
                (at, attr.clone(), Some(field))
            }
            _ => return fail(&at, "must name an attribute or a field, and not both"),
        };
        check(!readings.iter().any(|r| r.attr == name && r.field == field), &source, "is read twice")?;
        readings.push(Reading { attr: name, field, is: is(&c["is"], &format!("{at}.is"))? });
    }
    Ok(readings)
}

/// `parts`: how many parts the target has.
fn claims(o: &Map<String, Value>, at: &str, parts: usize) -> Checked<Vec<Claimed>> {
    let claimed_at = format!("{at}.claimed");
    let Some(given) = o["claimed"].as_array() else {
        return fail(&claimed_at, "must be a list: the parts the address only states, or [] when there are none");
    };
    let mut claimed = Vec::new();
    for c in given {
        let part = if one_of(c, &claimed_at, &["profile", "post"])? == "profile" { Claimed::Profile } else { Claimed::Post };
        check(!claimed.contains(&part), &claimed_at, "names one part twice")?;
        claimed.push(part);
    }
    claimed.sort();
    check(!claimed.contains(&Claimed::Post) || o.contains_key("post"), &claimed_at, "this target has no post")?;
    if let Some(b) = o.get("bound") {
        let at = format!("{at}.bound");
        one_of(b, &at, &["scoped", "site_refuses"])?;
        check(parts > 1, &at, "only for a target of two parts or more, such as a name and a number")?;
        check(claimed.is_empty(), &at, "only when nothing is claimed")?;
    } else {
        let answered = parts < 2 || !claimed.is_empty();
        check(answered, &claimed_at, "a target of two parts or more, such as a name and a number: say what it only claims, or why nothing is (\"bound\": \"scoped\" or \"site_refuses\")")?;
    }
    Ok(claimed)
}

fn permalink(value: &Value, at: &str, hosts: &[String], parts: &Parts, held: &[&Arc<Part>]) -> Checked<Template> {
    let text = string(value, at)?;
    let on_host = text.strip_prefix("https://").and_then(|t| t.split_once('/')).is_some_and(|(h, _)| hosts.iter().any(|x| x == h));
    check(on_host, at, "must start with https://, one of the hosts of the network, and a slash")?;
    let t = template(value, at, parts, alphabet(LINK_TEXT))?;
    let named = parts_of([&t]);
    check(named.len() == held.len() && held.iter().all(|p| holds(&named, p)), at, format_args!("must name every part of the target, and no other: {}", braces(held)))?;
    Ok(t)
}

/// Reads the entries of `targets`, and the form of each kind at its first entry.
struct Reader<'a> {
    hosts: &'a [String],
    parts: &'a Parts,
    links: &'a Map<String, Value>,
    forms: Vec<Form>,
    /// The profile and the post of each form, as the definition writes them.
    written: Vec<(&'a Value, Option<&'a Value>)>,
}

impl<'a> Reader<'a> {
    fn target(&mut self, entry: &'a Value, at: &str) -> Checked<Entry> {
        let field = |name: &str| format!("{at}.{name}");
        check(map(entry, at)?.contains_key("claimed"), &field("claimed"), "missing: does the site check that the name in the link owns the item? See \"Claimed parts\" in spec/DEFINITION.md")?;
        let t = object(entry, at, &["kind", "path", "profile", "claimed"], &["host", "query", "more", "page_id", "post", "bound"])?;
        let kind = one_of(&t["kind"], &field("kind"), &KINDS)?;
        let page = match t.get("page_id") {
            Some(p) => page_id(p, &field("page_id"), self.parts)?,
            None => Vec::new(),
        };
        check(page.is_empty() || !t.contains_key("more"), &field("more"), "an address that needs a page id is exact")?;
        let shape = shape(t, t.get("query"), at, self.hosts, self.parts)?;
        let in_address = parts_of(shape.path.iter().chain(shape.query.iter().map(|(_, q)| q)));

        let profile = template(&t["profile"], &field("profile"), self.parts, alphabet(PROFILE_TEXT))?;
        let in_profile = parts_of([&profile]);
        check(!in_profile.is_empty(), &field("profile"), "names no part of the address")?;
        let in_id = parts_of(page.first().map(|r| &r.is));
        check(in_profile.iter().all(|p| holds(&in_address, p) || holds(&in_id, p)), &field("profile"), format_args!("names a part that is not in the address{}", if page.is_empty() { "" } else { " nor in the page id" }))?;
        check(page.is_empty() || !in_profile.iter().all(|p| holds(&in_address, p)), &field("page_id.is"), "must hold a part of the profile that the address does not have")?;
        let length = |p: &Piece| match p {
            Piece::Text(t) => t.len(),
            Piece::Part(p) => p.max,
        };
        check(profile.iter().map(length).sum::<usize>() <= PROFILE_MAX, &field("profile"), format_args!("can be longer than {PROFILE_MAX} bytes"))?;

        let mut post = None;
        if let Some(p) = t.get("post") {
            let at = field("post");
            let read = template(p, &at, self.parts, alphabet(PLAIN))?;
            let [Piece::Part(number)] = read.as_slice() else { return fail(&at, "must be one part, and that part needs a codec") };
            check(number.codec.is_some(), &at, "must be one part, and that part needs a codec")?;
            check(holds(&in_address, number), &at, "names a part that is not in the address")?;
            check(!holds(&in_profile, number), &at, "names a part that is already in the profile")?;
            post = Some(number.clone());
        }
        let held: Vec<&Arc<Part>> = in_profile.iter().copied().chain(&post).collect();
        if !page.is_empty() {
            // An element of another item must never lend its id to this address.
            let checked = parts_of(page.iter().skip(1).map(|r| &r.is));
            let loose: Vec<_> = in_address.iter().copied().filter(|p| !holds(&checked, p)).collect();
            let at = field("page_id.checks");
            check(loose.is_empty(), &at, format_args!("must compare every part of the address: {}", braces(&loose)))?;
            check(!in_address.is_empty(), &at, "nothing ties the element to the link: the address has no part to compare")?;
        }
        let claimed = claims(t, at, held.len())?;

        if let Some(form) = self.forms.iter().position(|f| f.kind == kind) {
            let (known, number) = self.written[form];
            check(known == &t["profile"], &field("profile"), format_args!("every target of the kind \"{kind}\" must have the same profile"))?;
            check(number == t.get("post"), &field("post"), format_args!("every target of the kind \"{kind}\" must have the same post"))?;
            return Ok(Entry { shape, page, form, claimed });
        }
        let link_at = format!("permalink.{kind}");
        let Some(link) = self.links.get(kind) else { return fail(&link_at, "missing") };
        let bare = matches!(profile.as_slice(), [Piece::Part(_)]);
        check(!bare || post.is_some() || !ITEMS.contains(&kind), &field("profile"), format_args!("a {kind} without its author needs a fixed text in front of its id, such as \"{}:\": alone, it could be read as an account", &kind[..1]))?;
        // The chain has the profile and the post of a vote, and not its kind; and a vote on a post counts for its profile.
        let same = self.forms.iter().zip(&self.written).find(|(f, w)| {
            let owner = f.post.is_none() != post.is_none() && w.0 == &t["profile"];
            !owner && can_meet(&f.profile, &profile)
        });
        if let Some((same, _)) = same {
            return fail(&field("profile"), format_args!("one text could be the profile of the kind \"{kind}\" and of the kind \"{}\" and mean two things: start one of them with a fixed text of its own, such as \"{}:\"", same.kind, &kind[..1]));
        }
        let permalink = permalink(link, &link_at, self.hosts, self.parts, &held)?;
        self.forms.push(Form { kind: kind.to_owned(), profile, post, permalink });
        self.written.push((&t["profile"], t.get("post")));
        Ok(Entry { shape, page, form: self.forms.len() - 1, claimed })
    }
}

fn refusal(entry: &Value, at: &str, hosts: &[String], parts: &Parts) -> Checked<Refusal> {
    let o = object(entry, at, &["path", "reason"], &["host", "query", "more"])?;
    let mut params: Vec<String> = Vec::new();
    if let Some(q) = o.get("query") {
        let at = format!("{at}.query");
        for (i, name) in list(q, &at, QUERY_MAX)?.iter().enumerate() {
            let at = format!("{at}.{i}");
            let name = param_name(string(name, &at)?, &at)?;
            check(!params.contains(&name), &at, "is there twice")?;
            params.push(name);
        }
    }
    let shape = shape(o, None, at, hosts, parts)?;
    Ok(Refusal { shape, params, reason: one_of(&o["reason"], &format!("{at}.reason"), &REASONS)?.to_owned() })
}

fn network(value: &Value, outside: bool) -> Checked<Network> {
    // Another spec may have other fields: say this first.
    check(map(value, "")?.get("spec").and_then(Value::as_f64) == Some(1.0), "spec", "must be 1")?;
    let o = object(value, "", &["spec", "id", "name", "status", "rank", "hosts", "vars", "targets", "refuse", "permalink"], &[])?;
    let id = identifier(&o["id"], "id")?;
    let name = brand(&o["name"])?;
    let status = match one_of(&o["status"], "status", &["proposed", "reserved", "active", "frozen"])? {
        "proposed" => Status::Proposed,
        "reserved" => Status::Reserved,
        "active" => Status::Active,
        _ => Status::Frozen,
    };
    let r = object(&o["rank"], "rank", &["name", "byte", "named_from", "layout"], &[])?;
    let rank_name = identifier(&r["name"], "rank.name")?;
    let number = match &r["byte"] {
        Value::Null => None,
        byte => Some(integer(byte, "rank.byte", 0, 255)? as u8),
    };
    check(number.is_some() || status == Status::Proposed, "rank.byte", "only a network that is proposed has no number")?;
    let named_from = release(&r["named_from"], "rank.named_from")?;
    one_of(&r["layout"], "rank.layout", &["plain"])?;

    let hosts = host_list(&o["hosts"], "hosts", None)?;
    let mut parts = Parts::new();
    for (n, v) in entries(&o["vars"], "vars", VARS_MAX)? {
        parts.insert(n.clone(), Arc::new(part(n, v, &format!("vars.{n}"))?));
    }
    let links = map(&o["permalink"], "permalink")?;
    let mut reader = Reader { hosts: &hosts, parts: &parts, links, forms: Vec::new(), written: Vec::new() };
    let mut targets = Vec::new();
    for (i, t) in list(&o["targets"], "targets", ENTRIES_MAX)?.iter().enumerate() {
        targets.push(reader.target(t, &format!("targets.{i}"))?);
    }
    let forms = reader.forms;
    for (i, t) in targets.iter().enumerate() {
        let linked = targets.iter().any(|other| other.form == t.form && other.page.is_empty());
        check(linked, &format!("targets.{i}.page_id"), format_args!("the kind \"{}\" needs an entry without a page id: the address its permalink leads to", forms[t.form].kind))?;
    }
    if let Some(kind) = links.keys().find(|k| !forms.iter().any(|f| f.kind == **k)) {
        return fail(&format!("permalink.{kind}"), "no target has this kind");
    }
    let Some(entries) = o["refuse"].as_array() else { return fail("refuse", "must be a list ([] when nothing is refused with a reason)") };
    check(entries.len() <= ENTRIES_MAX, "refuse", format_args!("at most {ENTRIES_MAX} entries"))?;
    let mut refuse = Vec::new();
    for (i, r) in entries.iter().enumerate() {
        refuse.push(refusal(r, &format!("refuse.{i}"), &hosts, &parts)?);
    }

    let shapes = targets.iter().map(|t| &t.shape).chain(refuse.iter().map(|r| &r.shape));
    let in_shapes = shapes.flat_map(|s| s.path.iter().chain(s.query.iter().map(|(_, q)| q)));
    let readings = || targets.iter().flat_map(|t| &t.page);
    let used = parts_of(in_shapes.chain(readings().map(|r| &r.is)));
    if let Some(p) = parts.values().find(|p| !holds(&used, p)) {
        return fail(&format!("vars.{}", p.name), "nothing uses this part");
    }

    let mut attributes: Vec<String> = Vec::new();
    for r in readings() {
        if !attributes.contains(&r.attr) {
            attributes.push(r.attr.clone());
        }
    }
    let params = targets.iter().flat_map(|t| t.shape.query.iter().map(|(name, _)| name.clone())).collect();
    let info = NetworkInfo { id, name, status, number, rank_name, named_from, hosts, kinds: forms.iter().map(|f| f.kind.clone()).collect(), attributes, outside };
    // Those that need the page come last: they never speak before an address that is a target by itself.
    targets.sort_by_key(|t| !t.page.is_empty());
    Ok(Network { info, targets, refuse, forms, params })
}

/// What a network has for itself only.
fn owned(n: &NetworkInfo) -> Vec<String> {
    let mut all = vec![format!("the id {}", n.id), format!("the RANK name {}", n.rank_name)];
    all.extend(n.number.map(|b| format!("the number {b}")));
    all.extend(n.hosts.iter().map(|h| format!("the host {h}")));
    all
}

/// Whether two hosts can be one site: they end in the same two names. Under a
/// longer suffix (co.uk) two strangers count as one site too: a definition
/// from outside is refused rather than let onto the site of another network.
pub fn same_site(a: &str, b: &str) -> bool {
    let end = |host: &str| host.rsplitn(3, '.').take(2).map(str::to_owned).collect::<Vec<_>>();
    end(a) == end(b)
}

/// What a definition from outside may be (spec/DEFINITION.md, "Definitions kept elsewhere").
fn from_outside(net: &NetworkInfo, ours: &[NetworkInfo]) -> Checked<()> {
    const NAME: usize = 32;
    const HOSTS: usize = 8;
    const FIRST_FOR_TESTS: u8 = 240;
    check(matches!(net.status, Status::Proposed | Status::Reserved), "status", "a definition from outside is proposed, or reserved with a number for tests")?;
    check(net.number.is_none_or(|n| n >= FIRST_FOR_TESTS), "rank.byte", format_args!("must be null, or a number for tests ({FIRST_FOR_TESTS} to 255): the others are given by the register only"))?;
    let plain = |name: &String| name.len() <= NAME && name.bytes().all(|b| (b' '..=b'~').contains(&b));
    let names_fit = match &net.name {
        Name::One(name) => plain(name),
        Name::ByLanguage(names) => names.values().all(plain),
    };
    check(names_fit, "name", format_args!("must be ASCII, at most {NAME} characters"))?;
    check(net.hosts.len() <= HOSTS, "hosts", format_args!("at most {HOSTS}"))?;
    for (i, host) in net.hosts.iter().enumerate() {
        if let Some(taken) = ours.iter().find(|n| n.hosts.iter().any(|h| same_site(h, host))) {
            return fail(&format!("hosts.{i}"), format_args!("is on the site of {}", taken.id));
        }
    }
    Ok(())
}

impl Definitions {
    /// Load definitions: each source is the text of a `network.json`. A
    /// definition with a mistake is left out and reported; two that claim the
    /// same host, id, number or RANK name are both left out.
    pub fn load(sources: &[impl AsRef<str>]) -> (Definitions, Vec<DefinitionError>) {
        Self::load_with_outside(sources, &[] as &[&str])
    }

    /// The same, with definitions that are not of this repository, such as
    /// those that come with a module: they never take the place of one of
    /// `sources`, and follow the rules of "Definitions kept elsewhere". In
    /// the errors, their index goes on after `sources`.
    pub fn load_with_outside(sources: &[impl AsRef<str>], outside: &[impl AsRef<str>]) -> (Definitions, Vec<DefinitionError>) {
        let mut definitions = Definitions::default();
        let mut errors = Vec::new();
        let mut claims = HashMap::new();
        let ours: Vec<(usize, &str)> = sources.iter().map(AsRef::as_ref).enumerate().collect();
        let known = definitions.add(&ours, None, &mut claims, &mut errors);
        let theirs: Vec<(usize, &str)> = outside.iter().enumerate().map(|(i, s)| (sources.len() + i, s.as_ref())).collect();
        definitions.add(&theirs, Some(&known), &mut claims, &mut errors);
        errors.sort_by_key(|e| e.index);
        (definitions, errors)
    }

    /// `ours`: the networks a definition from outside must leave alone; None for ours. Gives every network that was read, also those left out.
    fn add(&mut self, sources: &[(usize, &str)], ours: Option<&[NetworkInfo]>, claims: &mut HashMap<String, usize>, errors: &mut Vec<DefinitionError>) -> Vec<NetworkInfo> {
        let mut good = Vec::new();
        for &(index, source) in sources {
            match read_json(source) {
                Err(message) => errors.push(DefinitionError { index, id: None, message }),
                Ok(value) => match network(&value, ours.is_some()).and_then(|net| ours.map_or(Ok(()), |o| from_outside(&net.info, o)).map(|()| net)) {
                    Ok(net) => good.push((index, net)),
                    Err(message) => errors.push(DefinitionError { index, id: value.get("id").and_then(Value::as_str).map(str::to_owned), message }),
                },
            }
        }
        for claim in good.iter().flat_map(|(_, n)| owned(&n.info)) {
            *claims.entry(claim).or_default() += 1;
        }
        let read = good.iter().map(|(_, n)| n.info.clone()).collect();
        for (index, net) in good {
            let contested: Vec<String> = owned(&net.info).into_iter().filter(|c| claims[c] > 1).collect();
            if contested.is_empty() {
                let place = self.networks.len();
                self.by_host.extend(net.info.hosts.iter().map(|h| (h.clone(), place)));
                self.networks.push(net);
            } else {
                errors.push(DefinitionError { index, id: Some(net.info.id), message: format!("another definition also claims {}", contested.join(", ")) });
            }
        }
        read
    }

    /// The networks that were loaded, in the order of the sources.
    pub fn networks(&self) -> impl Iterator<Item = &NetworkInfo> {
        self.networks.iter().map(|n| &n.info)
    }
}
