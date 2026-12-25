//! JSON with one meaning: a name that stands twice in one object is refused.
//! What else two readers could understand differently, serde_json refuses by
//! itself: half of a surrogate pair, a number too large, more than 127
//! brackets one in the other.
use std::collections::HashSet;

use serde_json::Value;

/// An object or a list that is open, and the place in it.
enum Level {
    Object { names: HashSet<String>, at: String },
    List(usize),
}

/// The value of a JSON text. serde_json alone keeps the last of two values
/// without a word, so a reader of the file would see one and the apps use
/// another.
pub(crate) fn read_json(text: &str) -> Result<Value, String> {
    let value = serde_json::from_str(text).map_err(|e| format!("not JSON: {e}"))?;
    match stands_twice(text) {
        Some((name, place)) => Err(format!("{} stands twice in an object, at {place}", Value::from(name))),
        None => Ok(value),
    }
}

/// The first name that stands twice in one object, and its place, in a text that is JSON.
fn stands_twice(text: &str) -> Option<(String, String)> {
    let mut levels = Vec::new();
    let mut is_name = false;
    let mut chars = text.char_indices();
    while let Some((start, c)) = chars.next() {
        match c {
            '"' => {
                let mut end = text.len();
                while let Some((i, c)) = chars.next() {
                    match c {
                        '\\' => _ = chars.next(),
                        '"' => {
                            end = i + 1;
                            break;
                        }
                        _ => {}
                    }
                }
                let (true, Some(Level::Object { names, at })) = (is_name, levels.last_mut()) else { continue };
                is_name = false;
                let string = &text[start..end];
                let name: String = serde_json::from_str(string).unwrap_or_else(|_| string.to_owned()); // "\u0069d" is "id"
                at.clone_from(&name);
                if !names.insert(name.clone()) {
                    let place: Vec<String> = levels.iter().map(|l| match l { Level::Object { at, .. } => at.clone(), Level::List(i) => i.to_string() }).collect();
                    return Some((name, place.join(".")));
                }
            }
            '{' => {
                levels.push(Level::Object { names: HashSet::new(), at: String::new() });
                is_name = true;
            }
            '[' => {
                levels.push(Level::List(0));
                is_name = false;
            }
            '}' | ']' => _ = levels.pop(),
            ',' => match levels.last_mut() {
                Some(Level::List(i)) => *i += 1,
                Some(Level::Object { .. }) => is_name = true,
                None => {}
            },
            _ => {}
        }
    }
    None
}
