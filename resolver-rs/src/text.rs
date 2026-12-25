//! The target of a shared or pasted text (spec/DEFINITION.md, "Links in a text").
use std::ops::RangeInclusive;

use crate::{
    definitions::Definitions,
    resolve::{NoTarget, Target},
};

/// In UTF-16 units, as JavaScript counts a text.
const TEXT_MAX: usize = 16384;
const LINKS_MAX: usize = 32;
const CLOSING_MAX: usize = 64;
/// What may stand right before a link, besides a character that is not ASCII.
const BEFORE: &str = "([{'*,;:!|";
/// What may stand right after a link without being part of it.
const AFTER: &str = ".,;:!?)]}'*|";
/// Marks of emphasis that can also be part of an id.
const EMPHASIS: [char; 2] = ['_', '~'];

type Ranges = &'static [RangeInclusive<char>];
/// Marks of punctuation that are not ASCII and that nobody takes for a part of an address.
const MARKS: Ranges = &[
    '\u{ab}'..='\u{ab}', '\u{bb}'..='\u{bb}', '\u{2018}'..='\u{201f}', '\u{2039}'..='\u{203a}', '\u{203c}'..='\u{203c}', '\u{2047}'..='\u{2049}',
    '\u{3001}'..='\u{3002}', '\u{3008}'..='\u{3011}', '\u{3014}'..='\u{301b}', '\u{301d}'..='\u{301f}', '\u{ff01}'..='\u{ff01}', '\u{ff08}'..='\u{ff09}',
    '\u{ff0c}'..='\u{ff0c}', '\u{ff1b}'..='\u{ff1b}', '\u{ff1f}'..='\u{ff1f}', '\u{ff3b}'..='\u{ff3b}', '\u{ff3d}'..='\u{ff3d}', '\u{ff5b}'..='\u{ff5b}',
    '\u{ff5d}'..='\u{ff5d}', '\u{ff5f}'..='\u{ff64}',
];
/// Letters of the scripts that are written without spaces: kana, Han, Hangul.
const UNSPACED: Ranges = &[
    '\u{3041}'..='\u{3096}', '\u{30a1}'..='\u{30fa}', '\u{30fc}'..='\u{30fc}', '\u{4e00}'..='\u{9fff}', '\u{ac00}'..='\u{d7a3}',
];
/// Those that are a numeral, also a formal one, or look like a digit, a dash, a slash or a box in the place of one.
const LIKE_DIGITS: &str = concat!(
    "\u{4e00}\u{4e8c}\u{4e09}\u{56db}\u{4e94}\u{516d}\u{4e03}\u{516b}\u{4e5d}\u{5341}\u{767e}\u{5343}\u{4e07}\u{842c}\u{4ebf}\u{5104}\u{5146}\u{96f6}\u{4e24}\u{5169}\u{5eff}\u{5345}\u{534c}\u{4e17}\u{5e7a}\u{5f0c}\u{5f0d}\u{5f0e}",
    "\u{58f1}\u{58f9}\u{5f10}\u{8d30}\u{8cb3}\u{8cae}\u{53c2}\u{53c1}\u{53c3}\u{53c4}\u{8086}\u{4f0d}\u{9678}\u{9646}\u{6f06}\u{67d2}\u{634c}\u{7396}\u{62fe}\u{4f70}\u{4edf}\u{9621}\u{964c}",
    "\u{4e28}\u{4e3f}\u{53e3}\u{5de5}\u{535c}\u{30ce}\u{30cb}\u{30ed}\u{30a8}\u{30fc}",
);
/// Two of these say that a link was cut short.
const DOTS: [char; 7] = ['.', '\u{3002}', '\u{ff61}', ',', '\u{3001}', '\u{ff64}', '\u{ff0c}'];
/// Characters nobody sees: direction marks, joiners, spaces without width.
const HIDDEN: Ranges = &['\u{200b}'..='\u{200f}', '\u{2060}'..='\u{2060}', '\u{2066}'..='\u{2069}', '\u{feff}'..='\u{feff}'];

fn among(ranges: Ranges, c: char) -> bool {
    ranges.iter().any(|r| r.contains(&c))
}

/// Why a text gives no target.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum NoTextTarget {
    /// Its one link gives none.
    Link(NoTarget),
    /// Several links that do not all give one target, or a link that can be read in two ways.
    SeveralTargets,
    /// A text without a link, or one beyond the limits.
    NoLink,
}

/// Characters that end a word: white space, quotes, angle brackets.
fn ends_word(c: char) -> bool {
    matches!(c, '\t'..='\r' | ' ' | '"' | '<' | '>' | '`' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}')
}

/// Whether a mark such as "_" opens an emphasis in the text: nothing that belongs to a word stands before it, and no end of a word behind it.
fn opens(mark: char, text: &str) -> bool {
    text.match_indices(mark).any(|(i, _)| {
        let in_word = text[..i].ends_with(|c: char| c.is_ascii_alphanumeric());
        !in_word && !text[i + 1..].starts_with(ends_word)
    })
}

/// Percent signs undone in one step, also those that hide another percent sign: "%2f" and "%252f" are "/".
fn unhide(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some((before, after)) = rest.split_once('%') {
        out.push_str(before);
        let inner = after.trim_start_matches("25");
        let hidden = inner.get(..2).filter(|h| h.bytes().all(|d| d.is_ascii_hexdigit())).and_then(|h| u8::from_str_radix(h, 16).ok());
        rest = match hidden {
            Some(byte) => {
                out.push(char::from(byte).to_ascii_lowercase());
                &inner[2..]
            }
            None => {
                out.push('%');
                inner
            }
        };
    }
    out + rest
}

/// The character that the source of a page writes by number or name, from its "&", and what is behind it.
fn reference(text: &str) -> Option<(char, &str)> {
    let mut inner = text.strip_prefix('&')?;
    while let Some(more) = inner.strip_prefix("amp;") {
        inner = more;
    }
    let names = [("sol;", '/'), ("bsol;", '\\'), ("colon;", ':'), ("period;", '.')];
    if let Some(found) = names.iter().find_map(|&(name, c)| Some((c, inner.strip_prefix(name)?))) {
        return Some(found);
    }
    let digits = inner.strip_prefix('#')?;
    let (digits, radix) = digits.strip_prefix('x').map_or((digits, 10), |hex| (hex, 16));
    let behind = digits.trim_start_matches(|c: char| c.is_digit(radix));
    let number = digits[..digits.len() - behind.len()].trim_start_matches('0');
    let code = u8::from_str_radix(number, radix).ok().filter(u8::is_ascii_graphic)?;
    Some((char::from(code).to_ascii_lowercase(), behind.strip_prefix(';').unwrap_or(behind)))
}

/// Characters by number or name undone in one step: "&#47;", "&#x2f;", "&sol;" and "&amp;sol;" are "/".
fn named(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        let (c, behind) = reference(&rest[at..]).unwrap_or(('&', &rest[at + 1..]));
        out.push(c);
        rest = behind;
    }
    out + rest
}

/// Every slash as "/", and right behind the host: "x.com.:443\\" is "x.com/".
fn slashes(text: &str) -> String {
    let text = text.replace('\\', "/");
    let mut out = String::new();
    let mut rest = text.as_str();
    while let Some((before, behind)) = rest.split_once('/') {
        rest = behind;
        let name = before.trim_end_matches(|c: char| c.is_ascii_digit());
        let before = name.strip_suffix(':').filter(|_| name.len() < before.len()).unwrap_or(before);
        out.push_str(before.strip_suffix('.').unwrap_or(before));
        out.push('/');
    }
    out + rest
}

/// The host a run of its characters ends with: "...x.com" and "-x.com" are x.com behind a mark of the text, "not-x.com" is another one.
fn host_at_end(run: &str) -> &str {
    let mark = |b: &u8| matches!(b, b'.' | b'-');
    match run.as_bytes().windows(2).rposition(|two| two.iter().all(mark)) {
        Some(i) => &run[i + 2..],
        None => run.strip_prefix(['.', '-']).unwrap_or(run),
    }
}

/// "[address](address)": the address, and what is behind both. None when the two differ in anything.
fn shown_twice(word: &str, at: usize) -> Option<(&str, &str)> {
    let (address, again) = word[at..].split_once("](").filter(|_| word[..at].ends_with('['))?;
    Some((address, again.strip_prefix(address)?.strip_prefix(')')?))
}

/// Whether nothing behind a link in its word can belong to the address: only
/// marks and closing characters stand there; or, right behind the `number`
/// that ends the link, letters of a script written without spaces. This names
/// what may stand there. Whatever else does, there is no target.
fn ends_before(behind: &str, last: Option<char>, number: bool) -> bool {
    let seen: Vec<char> = last.into_iter().chain(behind.chars().filter(|&c| !among(HIDDEN, c))).collect();
    let after = &seen[usize::from(last.is_some())..];
    let mark = |c: char| AFTER.contains(c) || among(MARKS, c);
    if seen.windows(2).any(|two| two.iter().all(|c| DOTS.contains(c))) {
        return false;
    }
    if after.iter().all(|&c| mark(c)) {
        return after.len() <= CLOSING_MAX;
    }
    number && behind.starts_with(|c| among(UNSPACED, c) && !LIKE_DIGITS.contains(c)) && after.iter().all(|&c| mark(c) || among(UNSPACED, c))
}

/// One link: where it starts in the text, its characters to the end of its
/// word, and what stands behind it in "[address](address)".
struct Place<'t> {
    at: usize,
    word: &'t str,
    behind: &'t str,
}

impl Definitions {
    /// Whether a piece of a word holds a link, in clear or behind percent
    /// signs: "://", or a host of a known network and a slash. Beside another
    /// link the host may be `glued` to what stands before it.
    fn holds_link(&self, piece: &str, glued: bool) -> bool {
        let text = slashes(&named(&unhide(&piece.to_ascii_lowercase())));
        let in_host = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '.' || c == '-';
        text.contains("://")
            || text.match_indices('/').any(|(slash, _)| {
                // "x.com:/" is "x.com/" too.
                let before = &text[..slash];
                let before = before.strip_suffix(':').map_or(before, |host| host.strip_suffix('.').unwrap_or(host));
                if glued {
                    self.by_host.keys().any(|h| before.ends_with(h.as_str()))
                } else {
                    self.by_host.contains_key(host_at_end(&before[before.trim_end_matches(in_host).len()..]))
                }
            })
    }

    /// The links of a text; None for one that cannot be read.
    fn links<'t>(&self, text: &'t str) -> Vec<Option<Place<'t>>> {
        let mut links = Vec::new();
        let mut start = 0;
        for with_end in text.split_inclusive(ends_word) {
            let from = start;
            start += with_end.len();
            let word = with_end.trim_end_matches(ends_word);
            let lower = word.to_ascii_lowercase();
            let Some(scheme) = lower.find("://") else {
                if self.holds_link(&lower, false) {
                    links.push(None);
                }
                continue;
            };
            let https = lower[..scheme].strip_suffix("https").filter(|before| {
                let before = before.trim_end_matches(EMPHASIS);
                before.chars().next_back().is_none_or(|c| !c.is_ascii() || BEFORE.contains(c))
            });
            let front = https.unwrap_or(&lower[..scheme]);
            let (own, behind) = https.and_then(|before| shown_twice(word, before.len())).unwrap_or((&word[front.len()..], ""));
            links.push(https.map(|before| Place { at: from + before.len(), word: own, behind }));
            // Anything after its host that reads as a link too, or in front of it: two links in one word.
            let host = &own[scheme + 3 - front.len()..];
            let after_host = host.find(['/', '?', '#']).map_or("", |i| &host[i..]);
            if [front, after_host, behind].iter().any(|piece| self.holds_link(piece, true)) {
                links.push(None);
            }
            if links.len() > LINKS_MAX {
                break;
            }
        }
        links
    }

    /// One link of a text. No address holds a character that is not ASCII: the first one behind the host may end the link.
    fn read_link(&self, text: &str, place: &Option<Place<'_>>) -> Result<Target, NoTextTarget> {
        let none = NoTextTarget::Link(NoTarget::BadAddress);
        let Some(Place { at, word, behind }) = place else { return Err(none) };
        let marks = EMPHASIS.map(|m| opens(m, &text[..*at]).then_some(m));
        let cut = word.find(|c: char| !c.is_ascii());
        let (link, after) = word.split_at(cut.unwrap_or(word.len()));
        let target = self.read_ascii(link, |c| AFTER.contains(c) || marks.contains(&Some(c)))
            .map_err(|e| if cut.is_none() || e == NoTextTarget::SeveralTargets { e } else { none.clone() })?;
        // The number of a post: another digit makes another one, and a letter none at all.
        let longer = |c: char| self.resolve(&format!("{link}{c}"));
        let number = || {
            target.post.is_some_and(|post| link.ends_with(&post.to_string()))
                && !longer('0').is_ok_and(|next| next.same_item(&target))
                && ('a'..='z').chain('A'..='Z').all(|c| matches!(longer(c), Err(NoTarget::NoMatch { .. } | NoTarget::BadAddress)))
        };
        let ended = cut.is_none() || ends_before(after, link.chars().next_back(), number());
        if ended && ends_before(behind, None, false) { Ok(target) } else { Err(none) }
    }

    /// One link, with and without the closing characters that may not belong to it.
    fn read_ascii(&self, link: &str, closes: impl Fn(char) -> bool) -> Result<Target, NoTextTarget> {
        let end = link.trim_end_matches(&closes).len();
        // A link cut short ("https://.../123...") is not the link that was meant.
        if link.len() - end > CLOSING_MAX || link[end..].contains("..") {
            return Err(NoTextTarget::Link(NoTarget::BadAddress));
        }
        // Each closing character may belong to the id: every reading must agree.
        let mut answer = self.resolve(link);
        for to in (end..link.len()).rev() {
            answer = match (answer, self.resolve(&link[..to])) {
                (Ok(a), Ok(b)) => Ok(a.merge(b).ok_or(NoTextTarget::SeveralTargets)?),
                (Ok(_), Err(NoTarget::Refused { .. })) | (Err(NoTarget::Refused { .. }), Ok(_)) => return Err(NoTextTarget::SeveralTargets),
                (known @ (Ok(_) | Err(NoTarget::Refused { .. })), _) => known,
                (_, next) => next,
            };
        }
        let target = answer.map_err(NoTextTarget::Link)?;
        // One further in, with no letter or digit behind it ("_see https://.../@alice_/"), may have closed the text too. It can only take the target away.
        let mut loose = false;
        for (i, c) in link[..end].char_indices().rev().take_while(|&(i, _)| i >= "https://".len()) {
            if !closes(c) {
                loose = !c.is_ascii_alphanumeric();
            } else if loose {
                match self.resolve(&link[..i]) {
                    Ok(other) if other.same_item(&target) => {}
                    Ok(_) | Err(NoTarget::Refused { .. }) => return Err(NoTextTarget::SeveralTargets),
                    Err(_) => {}
                }
            }
        }
        Ok(target)
    }

    /// The target of a shared or pasted text with one link, or with a link
    /// that is repeated. When any link of several cannot be read, gives no
    /// target or gives another one, the app cannot know which one is meant:
    /// no target.
    pub fn resolve_text(&self, text: &str) -> Result<Target, NoTextTarget> {
        if text.encode_utf16().count() > TEXT_MAX {
            return Err(NoTextTarget::NoLink);
        }
        let links = self.links(text);
        let Some((first, others)) = links.split_first() else { return Err(NoTextTarget::NoLink) };
        if others.is_empty() {
            return self.read_link(text, first);
        }
        let one_of_several = |place: &Option<Place<'_>>| self.read_link(text, place).map_err(|_| NoTextTarget::SeveralTargets);
        if links.len() > LINKS_MAX {
            return Err(NoTextTarget::SeveralTargets);
        }
        let mut target = one_of_several(first)?;
        for place in others {
            target = target.merge(one_of_several(place)?).ok_or(NoTextTarget::SeveralTargets)?;
        }
        Ok(target)
    }
}
