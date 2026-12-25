//! What holds for every input, tried on many random ones. No input makes the resolver panic.
use lotus_networks::{read_vote, vote_script, Definitions, Direction, NoTextTarget, Page};

/// The same numbers on every run (xorshift, 64 bits).
struct Random(u64);

impl Random {
    fn below(&mut self, n: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % n as u64) as usize
    }
    fn pick<'a>(&mut self, from: &[&'a str]) -> &'a str {
        from[self.below(from.len())]
    }
}

const LINKS: &[&str] = &[
    "https://demo.example/", "https://demo.example/@alice", "https://www.demo.example/@Alice/42", "HTTPS://demo.example/view?u=alice&n=42", "https://demo.example/g/garden:alice", "https://demo.example/r/1234567890/42", "https://demo.example/n/alice/42", "demo.example/@alice",
];
const PIECES: &[&str] = &[
    "https://", "https://", "HTTPS://", "://", "demo.example", "demo.example/", "www.demo.example/", "go.demo.example/", "@alice", "@alice/42", "view?u=alice&n=42", "g/garden:alice", "r/1234567890/42", "n/alice/42",
    "/", "/", "?", "&", "=", "#", ".", "..", "-", "_", "~", "@", ":", "%", "%2f", "%252f", "%25", "\\", " ", "\n", "\u{85}", "\u{3000}", "(", ")", "'", "*", "\u{3002}", "\u{1f44d}", "\u{212a}", "\u{130}", "\0", "0", "42", "18446744073709551616", "login", "AbC123",
];

fn definitions() -> Definitions {
    let demo = include_str!("../../conformance/demo.json");
    let (definitions, errors) = Definitions::load(&[demo]);
    assert_eq!(errors, []);
    definitions
}

#[test]
fn a_target_leads_to_its_address_and_to_its_vote_and_back() {
    let (d, mut random) = (definitions(), Random(24_122_026));
    let mut targets = 0;
    for _ in 0..20_000 {
        let mut text: String = (0..random.below(2)).map(|_| random.pick(PIECES)).collect();
        text += random.pick(LINKS);
        text.extend((0..random.below(4)).map(|_| random.pick(PIECES)));
        let page = Page { address: "https://demo.example/", attributes: &[("data-post", &text), ("data-view", &text)] };
        assert_eq!(d.resolve(&text), d.resolve_on_page(&text, &page), "{text:?}: the page has nothing to add");
        let found = [d.resolve(&text).ok(), d.resolve_text(&text).ok()];
        for target in found.into_iter().flatten() {
            targets += 1;
            let address = d.permalink(&target).unwrap_or_else(|| panic!("{text:?}: no address for {target:?}"));
            let back = d.resolve(&address).unwrap();
            assert_eq!((&back.kind, &back.profile, back.post), (&target.kind, &target.profile, target.post), "{text:?}");
            for direction in [Direction::For, Direction::Against] {
                let vote = read_vote(&vote_script(&target, direction).unwrap()).unwrap();
                assert_eq!((vote.direction, Some(vote.number), &vote.profile, vote.post), (direction, target.number, &target.profile, target.post), "{text:?}");
                let read = d.target_of_vote(vote.number, &vote.profile, vote.post).unwrap();
                assert_eq!(read.kind, target.kind, "{text:?}");
                assert!(target.claimed.iter().all(|c| read.claimed.contains(c)), "{text:?}");
            }
        }
    }
    assert!(targets > 5_000, "{targets}");
}

#[test]
fn any_bytes_are_a_vote_or_nothing() {
    let mut random = Random(1);
    let head = b"\x6a\x04RANK\x51\x01\xf0\x05alice\x08\0\0\0\0\0\0\0\x2a\x01A";
    for _ in 0..200_000 {
        let mut script = head[..random.below(head.len() + 1)].to_vec();
        for _ in 0..random.below(4) {
            let at = random.below(script.len() + 1);
            script.insert(at, random.below(256) as u8);
        }
        if let Some(vote) = read_vote(&script) {
            assert!((1..=64).contains(&vote.profile.len()) && vote.profile.bytes().all(|b| b.is_ascii_graphic()), "{script:?}");
        }
    }
}

#[test]
fn long_inputs_are_answered_at_once() {
    let d = definitions();
    for piece in PIECES {
        for text in [piece.repeat(16384 / piece.len()), format!("https://demo.example/{}", piece.repeat(2000 / piece.len())), piece.repeat(100_000)] {
            let _ = (d.resolve(&text), d.resolve_text(&text), read_vote(text.as_bytes()));
        }
    }
    assert_eq!(d.resolve_text(&"a".repeat(16385)), Err(NoTextTarget::NoLink));
}

#[test]
fn a_definition_cut_short_or_changed_is_refused_and_not_a_panic() {
    let demo = include_str!("../../conformance/demo.json");
    let mut random = Random(7);
    for _ in 0..3000 {
        let mut text = demo.to_owned();
        let at = random.below(text.len());
        match random.below(3) {
            0 => text.truncate(at),
            1 => drop(text.remove(at)),
            _ => text.insert_str(at, random.pick(&["\"", "{", "}", "[", "]", ",", ":", "0", "-", "null", "{user}", "\\u0000", "\u{1f44d}"])),
        }
        let (d, errors) = Definitions::load(&[&text]);
        assert_eq!(d.networks().count() + errors.len(), 1);
    }
}
