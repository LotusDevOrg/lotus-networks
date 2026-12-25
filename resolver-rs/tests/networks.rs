//! The test cases of the repository: networks/*/vectors.json and conformance/.
use std::{fs, path::PathBuf};

use lotus_networks::{read_vote, same_site, vote_script, Claimed, Definitions, Direction, NoTarget, NoTextTarget, Page, Target};
use serde_json::{json, Value};

fn root(path: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join(path)
}
fn text(path: PathBuf) -> String {
    fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}
fn rows<'v>(v: &'v Value, group: &str) -> impl Iterator<Item = &'v Value> {
    v[group].as_array().into_iter().flatten()
}
fn s<'v>(v: &'v Value, field: &str) -> &'v str {
    v[field].as_str().unwrap_or_else(|| panic!("no {field} in {v}"))
}
fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
fn claimed(v: &Value) -> Vec<Claimed> {
    [("profile", Claimed::Profile), ("post", Claimed::Post)].into_iter().filter(|(n, _)| v.as_array().is_some_and(|l| l.iter().any(|c| c == n))).map(|(_, c)| c).collect()
}
fn direction(v: &Value) -> Direction {
    if s(v, "direction") == "for" { Direction::For } else { Direction::Against }
}

/// demo.json with other values at some places, such as "targets.0.bound".
fn demo_with(set: &Value) -> Value {
    let mut demo: Value = serde_json::from_str(&text(root("conformance/demo.json"))).unwrap();
    for (path, value) in set.as_object().unwrap() {
        let (parents, last) = path.rsplit_once('.').map_or((None, path.as_str()), |(p, l)| (Some(p), l));
        let mut at = &mut demo;
        for key in parents.into_iter().flat_map(|p| p.split('.')) {
            at = match key.parse::<usize>() {
                Ok(i) => &mut at[i],
                Err(_) => &mut at[key],
            };
        }
        match at.as_array_mut() {
            Some(list) if last.parse() == Ok(list.len()) => list.push(value.clone()),
            Some(list) => list[last.parse::<usize>().unwrap()] = value.clone(),
            None => at[last] = value.clone(),
        }
    }
    demo
}

#[test]
fn other_definitions() {
    let all: Value = serde_json::from_str(&text(root("conformance/good-definitions.json"))).unwrap();
    for definition in all.as_array().unwrap() {
        let (d, errors) = Definitions::load(&[demo_with(&definition["set"]).to_string()]);
        assert_eq!(errors, [], "{}", definition["why"]);
        for case in rows(definition, "cases") {
            let mut attributes = vec![("data-post", "alice/42"), ("data-view", "eyJjIjotMTAwMTIzNDU2NywicCI6NDJ9")];
            attributes.extend(case["owner"].as_str().map(|owner| ("data-owner", owner)));
            let page = Page { address: "https://demo.example/n/alice", attributes: &attributes };
            if let Some(t) = case["target"].as_object() {
                let target = Target {
                    network: "demo".into(), number: None, kind: s(&case["target"], "kind").into(), profile: s(&case["target"], "profile").into(),
                    post: t["post"].as_str().map(|p| p.parse().unwrap()), claimed: vec![],
                };
                assert_eq!(d.permalink(&target).as_deref().unwrap_or("none"), s(case, "answer"), "{}: {case}", definition["why"]);
                continue;
            }
            if let Some(site) = case["site"].as_str() {
                let short = d.entity_key(site).map_or("none".to_owned(), |k| if k.page { format!("{} page", k.key) } else { k.key });
                assert_eq!(short, s(case, "answer"), "{}: {case}", definition["why"]);
                continue;
            }
            let answer = match case["text"].as_str() {
                Some(text) => d.resolve_text(text),
                None if case["page"] == true => d.resolve_on_page(s(case, "address"), &page).map_err(NoTextTarget::Link),
                None => d.resolve(s(case, "address")).map_err(NoTextTarget::Link),
            };
            let short = match answer {
                Ok(t) => {
                    let claimed: String = t.claimed.iter().map(|c| if *c == Claimed::Post { " post" } else { " profile" }).collect();
                    format!("{} {} {}{claimed}", t.kind, t.profile, t.post.map_or("-".to_owned(), |p| p.to_string()))
                }
                Err(NoTextTarget::Link(NoTarget::NoMatch { .. })) => "no_match".to_owned(),
                Err(NoTextTarget::Link(NoTarget::BadAddress)) => "bad_address".to_owned(),
                Err(NoTextTarget::Link(NoTarget::Refused { reason, .. })) => format!("refused {reason}"),
                Err(other) => format!("{other:?}"),
            };
            assert_eq!(short, s(case, "answer"), "{}: {case}", definition["why"]);
        }
    }
}

#[test]
fn a_definition_from_outside() {
    let cases: Value = serde_json::from_str(&text(root("conformance/outside.json"))).unwrap();
    for (bound, case) in rows(&cases, "bound").flat_map(|b| rows(&cases, "cases").map(move |c| (b, c))) {
        let mut demo = demo_with(&json!({ "targets.0.bound": bound, "targets.3.bound": bound, "targets.0.claimed": [], "targets.3.claimed": [] }));
        if let Some(add) = case["add"].as_str() {
            demo["targets"].as_array_mut().unwrap().push(cases["add"][add]["target"].clone());
            demo["permalink"]["video"] = cases["add"][add]["permalink"].clone();
        }
        let outside = case["outside"].as_bool().unwrap();
        if outside {
            demo["status"] = "reserved".into();
        }
        let demo = [demo.to_string()];
        let (d, errors) = if outside { Definitions::load_with_outside(&[""; 0], &demo) } else { Definitions::load(&demo) };
        assert_eq!(errors, []);
        assert_eq!(d.networks().next().unwrap().outside, outside);
        let target = d.resolve(s(case, "address")).unwrap();
        assert_eq!(target.claimed, claimed(&case["claimed"]), "{case}");
        assert_eq!(d.as_written(&target), s(case, "author") != "nothing_to_check", "{bound} {case}");
    }
}

#[test]
fn hosts_of_one_site() {
    let hosts: Value = serde_json::from_str(&text(root("conformance/hosts.json"))).unwrap();
    for (group, same) in [("one_site", true), ("two_sites", false)] {
        assert!(rows(&hosts, group).count() > 1);
        for pair in rows(&hosts, group) {
            let (a, b) = (pair[0].as_str().unwrap(), pair[1].as_str().unwrap());
            assert_eq!((same_site(a, b), same_site(b, a)), (same, same), "{pair}");
        }
    }
}

#[test]
fn texts_and_their_answers() {
    let all: Value = serde_json::from_str(&text(root("conformance/texts.json"))).unwrap();
    let networks: Vec<String> = rows(&all, "networks").map(|id| text(root("networks").join(id.as_str().unwrap()).join("network.json"))).collect();
    let (d, errors) = Definitions::load(&networks);
    assert_eq!(errors, []);
    let mut wrong = Vec::new();
    for (group, texts) in all["texts"].as_object().unwrap() {
        for case in texts.as_array().unwrap() {
            let answer = match d.resolve_text(case[0].as_str().unwrap()) {
                Ok(t) => format!("{}:{}{}", t.network, t.profile, t.post.map_or(String::new(), |p| format!("/{p}"))),
                Err(NoTextTarget::SeveralTargets) => "several_targets".into(),
                Err(NoTextTarget::NoLink) => "no_link".into(),
                Err(NoTextTarget::Link(NoTarget::Refused { reason, .. })) => format!("refused:{reason}"),
                Err(NoTextTarget::Link(NoTarget::BadAddress)) => "bad_address".into(),
                Err(NoTextTarget::Link(NoTarget::NotANetwork)) => "not_a_network".into(),
                Err(NoTextTarget::Link(NoTarget::NoMatch { .. })) => "no_match".into(),
            };
            if case[1] != answer.as_str() {
                wrong.push(format!("{group}: {case} gives {answer}"));
            }
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// The bytes that are not UTF-8 ("base64") are for the program that reads the file: here a source is a text.
#[test]
fn a_file_that_two_readers_could_understand_differently() {
    let told = |source: &str| Definitions::load(&[source]).1[0].message.clone();
    let all: Value = serde_json::from_str(&text(root("conformance/one-meaning.json"))).unwrap();
    for case in rows(&all, "cases") {
        let Some(source) = case["text"].as_str() else { continue };
        let message = told(source);
        let right = match case["error"].as_str() {
            None => !message.starts_with("not JSON: ") && !message.contains("stands twice"),
            Some("no JSON") => message.starts_with("not JSON: "),
            Some(error) => message.starts_with(&format!("{error}, at ")),
        };
        assert!(right, "{}: {message}", case["what"]);
    }
    for (source, place) in [
        (r#"{"x":{"a":1, "b":[{"c":1}], "a":2}}"#, "x.a"), (r#"[{"a":1},{"a":1,"a":1}]"#, "1.a"), (r#"{"l":[0,[1,2],{"b":0},{"a":[],"a":{}}]}"#, "l.3.a"),
        (r#"{"a":{"b":1},"c":{"b":1,"b":1}}"#, "c.b"), (r#"{"a":[{},{}],"b":1,"a":0}"#, "a"), (r#"{"a":[1,2],"b":[{"a":1,"a":1}]}"#, "b.0.a"),
    ] {
        assert!(told(source).ends_with(&format!(" stands twice in an object, at {place}")), "{source}: {}", told(source));
    }
    for source in [r#"{"a":"a","b":"a"}"#, r#"{"a":"{\"a\":1,\"a\":2}"}"#, r#"["a","a"]"#, r#"{"a":["a","b","a"]}"#, r#"{"a":"\\","b":"\\"}"#] {
        assert!(!told(source).contains("stands twice"), "{source}");
    }
}

#[test]
fn every_case_of_every_network() {
    let mut folders: Vec<PathBuf> = fs::read_dir(root("networks")).unwrap().map(|e| e.unwrap().path()).collect();
    folders.sort();
    let texts: Vec<String> = folders.iter().map(|f| text(f.join("network.json"))).collect();
    let (d, errors) = Definitions::load(&texts);
    assert_eq!(errors, []);
    assert_eq!(d.networks().count(), folders.len());
    for (folder, info) in folders.iter().zip(d.networks()) {
        assert!(network(&d, info, &serde_json::from_str(&text(folder.join("vectors.json"))).unwrap()) >= 20, "{}: few cases", info.id);
    }
}

#[test]
fn a_number_in_other_ways_of_writing_it() {
    let (all, demo): (Value, _) = (serde_json::from_str(&text(root("conformance/numbers.json"))).unwrap(), text(root("conformance/demo.json")));
    for (group, expected) in [("whole", None), ("not_whole", Some("vars.user.max"))] {
        assert!(rows(&all, group).count() > 5);
        for number in rows(&all, group) {
            let source = demo.replacen("\"max\": 10", &format!("\"max\": {}", number.as_str().unwrap()), 1);
            let (_, errors) = Definitions::load(&[source]);
            assert_eq!(errors.first().and_then(|e| e.message.split(": ").next()), expected, "{number}");
        }
    }
}

#[test]
fn a_target_that_no_vote_can_hold() {
    let right = Target { network: "demo".into(), number: Some(240), kind: "post".into(), profile: "alice".into(), post: Some(42), claimed: vec![] };
    let script = |change: fn(&mut Target)| {
        let mut target = right.clone();
        change(&mut target);
        vote_script(&target, Direction::For).map(|b| hex(&b))
    };
    assert_eq!(script(|_| {}).as_deref(), Some("6a0452414e4b5101f005616c69636508000000000000002a"));
    assert_eq!(script(|t| t.profile = "a".repeat(64)).map(|s| s.len()), Some(2 * (10 + 64 + 9)));
    for (what, change) in [
        ("no number", (|t| t.number = None) as fn(&mut Target)), ("the post 0", |t| t.post = Some(0)), ("no profile", |t| t.profile.clear()),
        ("65 characters", |t| t.profile = "a".repeat(65)), ("a space", |t| t.profile = "a b".into()), ("a letter that is not ASCII", |t| t.profile = "\u{e9}".into()),
    ] {
        assert_eq!(script(change), None, "{what}");
    }
}

/// How many cases were asked.
fn network(d: &Definitions, info: &lotus_networks::NetworkInfo, v: &Value) -> usize {
    let mut asked = 0;
    let mut ask = |a: &str| { asked += 1; d.resolve(a) };
    let full = |t: &Value| Target {
        network: info.id.clone(), number: info.number, kind: s(t, "kind").into(), profile: s(t, "profile").into(),
        post: t.get("post").and_then(Value::as_str).map(|p| p.parse().unwrap()), claimed: claimed(&t["claimed"]),
    };
    let item = |r: Result<Target, NoTarget>| r.map(|t| Target { claimed: vec![], ..t });
    let bare = |t: &Target| Ok(Target { claimed: vec![], ..t.clone() });

    for t in rows(v, "target") {
        let (address, target) = (s(t, "address"), full(t));
        assert_eq!(ask(address), Ok(target.clone()), "{address}");
        assert_eq!(d.resolve_text(&format!("See {address}, please.")), Ok(target.clone()), "{address}");
        let link = d.permalink(&target);
        assert_eq!(link.as_deref(), Some(s(t, "permalink")), "{address}");
        assert_eq!(item(ask(&link.unwrap())), bare(&target), "{address}");
        if let Some(n) = info.number {
            assert_eq!(item(d.target_of_vote(n, &target.profile, target.post).ok_or(NoTarget::BadAddress)), bare(&target), "{address}");
        }
    }
    for g in rows(v, "same") {
        let first = rows(v, "target").find(|t| t["address"] == g["address"]).unwrap();
        for a in rows(g, "variants") {
            assert_eq!(ask(a.as_str().unwrap()), Ok(Target { claimed: claimed(&g["claimed"]), ..full(first) }), "{a}");
        }
    }
    for n in rows(v, "none") {
        let got = ask(s(n, "address"));
        match n.get("reason") {
            Some(r) => assert_eq!(got, Err(NoTarget::Refused { network: info.id.clone(), reason: r.as_str().unwrap().into() }), "{n}"),
            None => assert!(!matches!(got, Ok(_) | Err(NoTarget::Refused { .. })), "{n}: {got:?}"),
        }
    }
    for a in rows(v, "forgery").chain(rows(v, "short_link")) {
        assert!(ask(a.as_str().unwrap()).is_err(), "{a}");
    }
    for c in rows(v, "claimed").chain(v.get("claimed")).flat_map(|c| rows(c, "entries")) {
        assert_eq!(ask(s(c, "address")).map(|t| t.claimed), Ok(claimed(&c["claimed"])), "{c}");
    }
    for pair in rows(v, "not_the_same") {
        let [a, b] = [0, 1].map(|i| item(ask(pair[i].as_str().unwrap())).unwrap());
        assert_ne!(a, b, "{pair}");
    }
    for c in rows(v, "page_id") {
        let held: Vec<(String, String)> = c["page"]["attributes"].as_object().unwrap().iter().map(|(k, v)| (k.clone(), attribute(v))).collect();
        let attributes: Vec<(&str, &str)> = held.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
        let page = Page { address: c["page"]["address"].as_str().unwrap_or(""), attributes: &attributes };
        let lookup = Err(NoTarget::Refused { network: info.id.clone(), reason: "needs_lookup".into() });
        let expected = if c["target"].is_null() { lookup.clone() } else { Ok(full(&c["target"])) };
        assert_eq!(d.resolve_on_page(s(c, "address"), &page), expected, "{c}");
        assert_eq!(ask(s(c, "address")), lookup, "{c}");
        for wrong in [Page { address: "https://other.example/", ..page }, Page { attributes: &attributes[1..], ..page }] {
            assert_eq!(d.resolve_on_page(s(c, "address"), &wrong), lookup, "{c}");
        }
    }
    for c in rows(v, "chain") {
        assert_eq!(vote_script(&ask(s(c, "address")).unwrap(), direction(c)).map(|b| hex(&b)).as_deref(), Some(s(c, "script")), "{c}");
    }
    for o in rows(v, "old") {
        let script = s(o, "script");
        let bytes: Vec<u8> = (0..script.len()).step_by(2).map(|i| u8::from_str_radix(&script[i..i + 2], 16).unwrap()).collect();
        let vote = read_vote(&bytes).unwrap();
        assert_eq!((vote.direction, Some(vote.number), vote.profile.as_str()), (direction(o), info.number, s(o, "profile")), "{o}");
        assert_eq!(d.target_of_vote(vote.number, &vote.profile, vote.post).map(|t| t.kind).as_deref(), o["kind"].as_str(), "{o}");
    }
    asked
}

/// An attribute as the page has it, or the text it holds in base64url.
fn attribute(v: &Value) -> String {
    const DIGITS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let Some(held) = v.get("base64url") else { return v.as_str().unwrap().into() };
    let bits: String = held.as_str().unwrap().bytes().map(|b| format!("{b:08b}")).collect();
    bits.as_bytes().chunks(6).map(|six| {
        let six = format!("{:0<6}", std::str::from_utf8(six).unwrap());
        char::from(DIGITS[usize::from_str_radix(&six, 2).unwrap()])
    }).collect()
}
