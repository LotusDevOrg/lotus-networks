//! The plain vote script of RANK (spec/TARGETS.md): written, and read back.
use crate::{definitions::Definitions, resolve::Target};

/// The side of a vote.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Direction {
    /// OP_1.
    For,
    /// OP_0.
    Against,
}

/// A plain vote as it stands on the chain.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Vote {
    /// For or against.
    pub direction: Direction,
    /// The number of the network.
    pub number: u8,
    /// The profile, without the zero bytes that older apps add.
    pub profile: String,
    /// The number of the item.
    pub post: Option<u64>,
}

/// OP_RETURN, then a push of "RANK".
const HEAD: &[u8] = b"\x6a\x04RANK";
const OP_1: u8 = 0x51;
const OP_0: u8 = 0x00;
const PUSH_MAX: u8 = 75;
const PROFILE_MAX: usize = 64;
const LABEL_MAX: usize = 48;

/// 1 to 64 printable ASCII characters without a space.
fn is_profile(text: &[u8]) -> bool {
    (1..=PROFILE_MAX).contains(&text.len()) && text.iter().all(u8::is_ascii_graphic)
}

/// The script of a vote: OP_RETURN, "RANK", for or against, the number of the
/// network, the profile and, if any, the post as 8 bytes. None when the
/// network has no number or the target is not well formed.
pub fn vote_script(target: &Target, direction: Direction) -> Option<Vec<u8>> {
    let number = target.number?;
    let profile = target.profile.as_bytes();
    if !is_profile(profile) || target.post == Some(0) {
        return None;
    }
    let sign = if direction == Direction::For { OP_1 } else { OP_0 };
    let mut script = [HEAD, &[sign, 1, number, profile.len() as u8], profile].concat();
    if let Some(post) = target.post {
        script.push(8);
        script.extend(post.to_be_bytes());
    }
    Some(script)
}

/// Read a plain vote. Zero bytes in the profile are left out, as every node
/// does (older apps fill it with them); a display name after the target is
/// not part of it. None for anything else.
pub fn read_vote(script: &[u8]) -> Option<Vote> {
    let (&sign, mut rest) = script.strip_prefix(HEAD)?.split_first()?;
    let direction = match sign {
        OP_1 => Direction::For,
        OP_0 => Direction::Against,
        _ => return None,
    };
    let mut pushes: Vec<&[u8]> = Vec::new();
    while let Some((&size, after)) = rest.split_first() {
        if !(1..=PUSH_MAX).contains(&size) || pushes.len() == 4 {
            return None;
        }
        let (push, after) = after.split_at_checked(size.into())?;
        pushes.push(push);
        rest = after;
    }
    let (&[number], &[padded, ref after @ ..]) = (*pushes.first()?, pushes.get(1..)?) else { return None };
    let profile: Vec<u8> = padded.iter().copied().filter(|&b| b != 0).collect();
    if !is_profile(&profile) {
        return None;
    }
    // Exactly 8 bytes after the profile are a post; anything else is a label.
    let (post, label) = match *after {
        [] => (None, None),
        [one] => <[u8; 8]>::try_from(one).map_or((None, Some(one)), |post| (Some(post), None)),
        [post, label] => (Some(<[u8; 8]>::try_from(post).ok()?), Some(label)),
        _ => return None,
    };
    if label.is_some_and(|l| l.len() > LABEL_MAX || l.contains(&0)) {
        return None;
    }
    Some(Vote { direction, number, profile: String::from_utf8(profile).ok()?, post: post.map(u64::from_be_bytes) })
}

impl Definitions {
    /// The target of a vote read from the chain; None when no kind fits it.
    /// Two kinds never fit one vote: such a definition does not load. Whoever
    /// wrote the vote may have used a link with a false name, so the target
    /// claims all that any address of its kind may claim.
    pub fn target_of_vote(&self, number: u8, profile: &str, post: Option<u64>) -> Option<Target> {
        let net = self.networks.iter().find(|n| n.info.number == Some(number))?;
        let (i, form) = net.forms.iter().enumerate().find(|(_, f)| f.parts(profile, post).is_some())?;
        let mut claimed: Vec<_> = net.targets.iter().filter(|t| t.form == i).flat_map(|t| &t.claimed).copied().collect();
        claimed.sort();
        claimed.dedup();
        Some(Target { network: net.info.id.clone(), number: net.info.number, kind: form.kind.clone(), profile: profile.to_owned(), post, claimed })
    }
}
