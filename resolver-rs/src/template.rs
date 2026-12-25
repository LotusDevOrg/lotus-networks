//! Templates: fixed text and named parts, matched in one pass. No regular expression.
use std::{collections::HashSet, sync::Arc};

use crate::codecs::Codec;

/// A set of ASCII characters.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct Chars(u128);

impl Chars {
    pub fn of(text: &str) -> Self {
        text.bytes().fold(Chars(0), |set, b| set.with(b))
    }
    pub fn with(self, b: u8) -> Self {
        Chars(self.0 | 1u128.checked_shl(b.into()).unwrap_or(0))
    }
    pub fn has(self, b: u8) -> bool {
        b < 128 && self.0 >> b & 1 == 1
    }
    pub fn has_char(self, c: char) -> bool {
        u8::try_from(c).is_ok_and(|b| self.has(b))
    }
    pub fn holds(self, text: &str) -> bool {
        text.bytes().all(|b| self.has(b))
    }
    pub fn within(self, other: Chars) -> bool {
        self.0 & !other.0 == 0
    }
    fn meets(self, other: Chars) -> bool {
        self.0 & other.0 != 0
    }
}

/// A named part of an address (`vars` in a definition).
#[derive(Clone, Debug)]
pub(crate) struct Part {
    pub name: String,
    pub chars: Chars,
    pub min: usize,
    pub max: usize,
    pub lower: bool,
    pub prefix: String,
    pub not: Vec<String>,
    pub codec: Option<Codec>,
}

/// Fixed texts and parts, in order. Loading a definition makes sure that a
/// part is last or followed by a fixed text whose first character the part
/// cannot contain, so there is one way to read a text at most.
pub(crate) type Template = Vec<Piece>;

#[derive(Clone, Debug)]
pub(crate) enum Piece {
    Text(String),
    Part(Arc<Part>),
}

/// The parts found, by name. Few enough for a list.
pub(crate) type Values = Vec<(Arc<Part>, String)>;

pub(crate) fn value_of<'v>(values: &'v Values, part: &Part) -> Option<&'v str> {
    values.iter().find(|(p, _)| p.name == part.name).map(|(_, v)| v.as_str())
}

impl Part {
    /// The canonical value, or None when the text is not one.
    pub fn read(&self, text: &str) -> Option<String> {
        let value = if self.lower { text.to_ascii_lowercase() } else { text.to_owned() };
        let fits = (self.min..=self.max).contains(&value.len())
            && self.chars.holds(&value)
            && value.starts_with(&self.prefix)
            && !self.not.iter().any(|w| value.eq_ignore_ascii_case(w))
            && self.codec.is_none_or(|c| c.encode(&value).is_some());
        fits.then_some(value)
    }

    /// The characters it can have at a place of its value.
    fn at(&self, read: usize) -> Chars {
        match self.prefix.as_bytes().get(read) {
            _ if read >= self.max => Chars::default(),
            Some(&b) => Chars::default().with(b),
            None if self.lower => Chars(self.chars.0 & !Chars::of("ABCDEFGHIJKLMNOPQRSTUVWXYZ").0),
            None => self.chars,
        }
    }
}

impl Piece {
    fn at(&self, read: usize) -> Chars {
        match self {
            Piece::Text(t) => t.as_bytes().get(read).map_or(Chars::default(), |&b| Chars::default().with(b)),
            Piece::Part(p) => p.at(read),
        }
    }
    fn complete(&self, read: usize) -> bool {
        match self {
            Piece::Text(t) => read == t.len(),
            Piece::Part(p) => read >= p.min,
        }
    }
}

/// Match the whole text; the parts found are added to `values`. A part that is there already must be the same.
pub(crate) fn matches(template: &[Piece], text: &str, values: &mut Values) -> bool {
    let mut rest = text;
    for (i, piece) in template.iter().enumerate() {
        match piece {
            Piece::Text(t) => match rest.strip_prefix(t.as_str()) {
                Some(after) => rest = after,
                None => return false,
            },
            Piece::Part(part) => {
                let end = match template.get(i + 1) {
                    Some(Piece::Text(next)) => next.chars().next().and_then(|c| rest.find(c)),
                    _ => Some(rest.len()),
                };
                let Some((found, after)) = end.map(|e| rest.split_at(e)) else { return false };
                let Some(value) = part.read(found) else { return false };
                match value_of(values, part) {
                    Some(known) if known != value => return false,
                    Some(_) => {}
                    None => values.push((part.clone(), value)),
                }
                rest = after;
            }
        }
    }
    rest.is_empty()
}

/// The text of a template, or None when a value is missing.
pub(crate) fn fill(template: &[Piece], values: &Values) -> Option<String> {
    template.iter().map(|piece| match piece {
        Piece::Text(t) => Some(t.as_str()),
        Piece::Part(p) => value_of(values, p),
    }).collect()
}

/// Whether one text can match both templates. Reserved words and codecs are left out: a doubt counts as yes.
pub(crate) fn can_meet(a: &[Piece], b: &[Piece]) -> bool {
    // The piece of a and how many of its characters are read; the same for b.
    let mut seen = HashSet::from([(0, 0, 0, 0)]);
    let mut open = vec![(0, 0, 0, 0)];
    while let Some((i, n, j, m)) = open.pop() {
        let (x, y) = (a.get(i), b.get(j));
        if x.is_none() && y.is_none() {
            return true;
        }
        let steps = [
            x.is_some_and(|x| x.complete(n)).then_some((i + 1, 0, j, m)),
            y.is_some_and(|y| y.complete(m)).then_some((i, n, j + 1, 0)),
            x.zip(y).is_some_and(|(x, y)| x.at(n).meets(y.at(m))).then_some((i, n + 1, j, m + 1)),
        ];
        open.extend(steps.into_iter().flatten().filter(|&s| seen.insert(s)));
    }
    false
}
