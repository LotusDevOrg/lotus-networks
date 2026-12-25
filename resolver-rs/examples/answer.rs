//! Answers the questions of the checks (tools/lib/engine.ts), so that both
//! resolvers can be compared: one JSON object on the standard input, one on
//! the standard output.
use std::io::{self, Read};

use lotus_networks::{check_key, entity_target, read_vote, vote_script, Claimed, Definitions, Direction, EntityScheme, KeyProblem, Name, NetworkInfo, NoTarget, NoTextTarget, Page, Status, Target};
use serde_json::{json, Value};

fn target(t: &Target) -> Value {
    let claimed: Vec<&str> = t.claimed.iter().map(|c| if *c == Claimed::Profile { "profile" } else { "post" }).collect();
    json!({ "network": t.network, "number": t.number, "kind": t.kind, "profile": t.profile, "post": t.post.map(|p| p.to_string()), "claimed": claimed })
}

fn network(n: &NetworkInfo) -> Value {
    let name = match &n.name {
        Name::One(name) => json!(name),
        Name::ByLanguage(names) => json!(names),
    };
    let status = match n.status {
        Status::Proposed => "proposed",
        Status::Reserved => "reserved",
        Status::Active => "active",
        Status::Frozen => "frozen",
    };
    json!({ "id": n.id, "name": name, "status": status, "number": n.number, "rankName": n.rank_name, "namedFrom": n.named_from, "hosts": n.hosts, "kinds": n.kinds, "attributes": n.attributes, "outside": n.outside })
}

fn no_target(n: &NoTarget) -> Value {
    match n {
        NoTarget::NotANetwork => json!({ "result": "not_a_network" }),
        NoTarget::BadAddress => json!({ "result": "bad_address" }),
        NoTarget::NoMatch { network } => json!({ "result": "no_match", "network": network }),
        NoTarget::Refused { network, reason } => json!({ "result": "refused", "network": network, "reason": reason }),
    }
}

fn answer(r: Result<Target, NoTarget>) -> Value {
    r.map_or_else(|n| no_target(&n), |t| json!({ "result": "target", "target": target(&t) }))
}

fn text_answer(r: Result<Target, NoTextTarget>) -> Value {
    match r {
        Ok(t) => answer(Ok(t)),
        Err(NoTextTarget::Link(n)) => no_target(&n),
        Err(NoTextTarget::SeveralTargets) => json!({ "result": "several_targets" }),
        Err(NoTextTarget::NoLink) => json!({ "result": "no_link" }),
    }
}

fn text<'v>(v: &'v Value, field: &str) -> &'v str {
    v[field].as_str().unwrap_or("")
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn from_hex(text: &str) -> Option<Vec<u8>> {
    let digits = text.chars().map(|c| c.to_digit(16)).collect::<Option<Vec<_>>>()?;
    (digits.len() % 2 == 0).then(|| digits.chunks(2).map(|d| (d[0] * 16 + d[1]) as u8).collect())
}

/// What a question says of a target; None when no Rust target can say it (a number of 256, a post of 0).
fn asked(t: &Value) -> Option<Target> {
    let post = match &t["post"] {
        Value::Null => None,
        p => Some(p.as_str().filter(|p| !p.starts_with('0') && p.bytes().all(|b| b.is_ascii_digit()))?.parse().ok()?),
    };
    let number = match &t["number"] {
        Value::Null => None,
        n => Some(u8::try_from(n.as_u64()?).ok()?),
    };
    let claims = |name: &str| t["claimed"].as_array().is_some_and(|l| l.iter().any(|c| c == name));
    let claimed = [("profile", Claimed::Profile), ("post", Claimed::Post)].into_iter().filter(|(name, _)| claims(name)).map(|(_, c)| c).collect();
    Some(Target { network: text(t, "network").to_owned(), number, kind: text(t, "kind").to_owned(), profile: text(t, "profile").to_owned(), post, claimed })
}

fn one(d: &Definitions, q: &Value) -> Option<Value> {
    Some(match text(q, "ask") {
        "resolve" => match q.get("page") {
            None => answer(d.resolve(text(q, "text"))),
            Some(p) => {
                let attributes: Vec<(&str, &str)> = p["attributes"].as_object().into_iter().flatten().filter_map(|(k, v)| Some((k.as_str(), v.as_str()?))).collect();
                answer(d.resolve_on_page(text(q, "text"), &Page { address: text(p, "address"), attributes: &attributes }))
            }
        },
        "resolveText" => text_answer(d.resolve_text(text(q, "text"))),
        "permalink" => d.permalink(&asked(&q["target"])?)?.into(),
        "asWritten" => d.as_written(&asked(&q["target"])?).into(),
        "voteScript" => hex(&vote_script(&asked(&q["target"])?, if text(q, "direction") == "for" { Direction::For } else { Direction::Against })?).into(),
        "readVote" => {
            let v = read_vote(&from_hex(text(q, "script"))?)?;
            json!({ "direction": if v.direction == Direction::For { "for" } else { "against" }, "number": v.number, "profile": v.profile, "post": v.post.map(|p| p.to_string()) })
        }
        "targetOfVote" => {
            let vote = asked(&q["vote"])?;
            target(&d.target_of_vote(vote.number?, &vote.profile, vote.post)?)
        }
        "entityKey" => {
            let found = d.entity_key(text(q, "text"))?;
            json!({ "key": found.key, "scheme": if found.scheme == EntityScheme::Wd { "wd" } else { "dns" }, "page": found.page })
        }
        "checkKey" => match check_key(text(q, "key")).err()? {
            KeyProblem::TooLong => "too_long",
            KeyProblem::Scheme => "scheme",
            KeyProblem::Syntax => "syntax",
            KeyProblem::CheckDigit => "check_digit",
        }
        .into(),
        "entityTarget" => {
            let mut found = target(&entity_target(text(q, "key"))?);
            found["key"] = q["key"].clone();
            found
        }
        other => panic!("unknown question {other:?}"),
    })
}

fn main() -> io::Result<()> {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input)?;
    let group: Value = serde_json::from_str(&input)?;
    let texts = |field: &str| -> Vec<&str> { group[field].as_array().into_iter().flatten().filter_map(Value::as_str).collect() };
    let (definitions, errors) = Definitions::load_with_outside(&texts("definitions"), &texts("outside"));
    let errors: Vec<Value> = errors.iter().map(|e| json!({ "index": e.index, "message": e.message })).collect();
    let networks: Vec<Value> = definitions.networks().map(network).collect();
    let answers: Vec<Option<Value>> = group["questions"].as_array().into_iter().flatten().map(|q| one(&definitions, q)).collect();
    println!("{}", json!({ "errors": errors, "networks": networks, "answers": answers }));
    Ok(())
}
