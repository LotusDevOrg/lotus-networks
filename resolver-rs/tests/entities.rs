//! The test cases of entities/vectors.json.
use lotus_networks::{check_key, entity_id, entity_target, read_vote, vote_script, Definitions, Direction, EntityKey, EntityScheme, KeyProblem};
use serde_json::Value;

fn cases() -> Value {
    serde_json::from_str(include_str!("../../entities/vectors.json")).unwrap()
}
/// The cases of a group, each with the texts of two of its fields.
fn pairs<'v>(all: &'v Value, group: &str, [a, b]: [&str; 2]) -> Vec<(&'v str, &'v str)> {
    let rows: Vec<_> = all[group].as_array().unwrap().iter().map(|c| (c[a].as_str().unwrap(), c[b].as_str().unwrap())).collect();
    assert!(rows.len() >= 2, "{group}");
    rows
}

#[test]
fn the_key_of_an_address() {
    let all = cases();
    let definition = |id: &Value| std::fs::read_to_string(format!("{}/../networks/{}/network.json", env!("CARGO_MANIFEST_DIR"), id.as_str().unwrap())).unwrap();
    let (d, errors) = Definitions::load(&all["networks"].as_array().unwrap().iter().map(definition).collect::<Vec<_>>());
    assert_eq!((d.networks().count(), errors), (3, vec![]));
    for (i, (address, key)) in pairs(&all, "key", ["address", "key"]).into_iter().enumerate() {
        let page = all["key"][i]["page"] == true;
        let scheme = if key.starts_with("wd:") { EntityScheme::Wd } else { EntityScheme::Dns };
        assert_eq!(d.entity_key(address), Some(EntityKey { key: key.to_owned(), scheme, page }), "{address}");
        assert_eq!(check_key(key), Ok(()), "{key}");
    }
    for (address, why) in pairs(&all, "none", ["address", "why"]) {
        assert_eq!(d.entity_key(address), None, "{address}: {why}");
    }
    for address in all["forgery"].as_array().unwrap() {
        assert_eq!(d.entity_key(address.as_str().unwrap()), None, "{address}");
    }
    let long = |length: usize| format!("{:a<length$}", "https://example.com/");
    assert!(d.entity_key(&long(2048)).is_some_and(|k| k.key == "dns:example.com"));
    assert_eq!(d.entity_key(&long(2049)), None);
    for host in d.networks().flat_map(|n| &n.hosts) {
        for address in [format!("https://{host}/"), format!("https://www.{host}/"), format!("https://any.other.{host}/")] {
            assert_eq!(d.entity_key(&address), None, "{address}");
        }
    }
}

#[test]
fn the_id_of_a_key_and_what_is_no_key() {
    let all = cases();
    for (key, id) in pairs(&all, "id", ["key", "id"]) {
        assert_eq!(entity_id(key).as_deref(), Some(id), "{key}");
    }
    for (key, reason) in pairs(&all, "bad_key", ["key", "reason"]) {
        let problem = match reason {
            "too_long" => KeyProblem::TooLong,
            "scheme" => KeyProblem::Scheme,
            "syntax" => KeyProblem::Syntax,
            "check_digit" => KeyProblem::CheckDigit,
            other => panic!("{other}"),
        };
        assert_eq!((check_key(key), entity_id(key), entity_target(key)), (Err(problem), None, None), "{key}");
    }
}

#[test]
fn the_target_of_a_key_and_its_vote() {
    let all = cases();
    for (key, script) in pairs(&all, "chain", ["key", "script"]) {
        let case = all["chain"].as_array().unwrap().iter().find(|c| c["key"] == key).unwrap();
        let direction = if case["direction"] == "for" { Direction::For } else { Direction::Against };
        let target = entity_target(key).unwrap();
        assert_eq!((target.network.as_str(), target.number, target.kind.as_str(), target.post, target.claimed.len()), ("entity", Some(6), "entity", None, 0));
        let bytes = vote_script(&target, direction).unwrap();
        assert_eq!(bytes.iter().map(|b| format!("{b:02x}")).collect::<String>(), script, "{key}");
        let vote = read_vote(&bytes).unwrap();
        assert_eq!((vote.direction, vote.number, Some(vote.profile), vote.post), (direction, 6, entity_id(key), None), "{key}");
    }
}
