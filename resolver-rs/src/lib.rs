//! From a link to a RANK vote target, and back.
//!
//! The definitions of `networks/` say which addresses are targets;
//! `spec/DEFINITION.md` says how they are read. Everything here is pure: no
//! request, no clock, no state, and no input makes it panic.
//!
//! ```
//! use lotus_networks::{vote_script, Definitions, Direction};
//!
//! let (definitions, errors) = Definitions::load(&[include_str!("../../networks/twitter/network.json")]);
//! assert!(errors.is_empty());
//! let target = definitions.resolve("https://x.com/Alice/status/42").unwrap();
//! assert_eq!((target.profile.as_str(), target.post), ("alice", Some(42)));
//! assert_eq!(definitions.permalink(&target).unwrap(), "https://x.com/alice/status/42");
//! assert_eq!(vote_script(&target, Direction::For).unwrap().len(), 24);
//! ```
#![forbid(unsafe_code)]

mod address;
mod codecs;
mod definitions;
mod entity;
mod fields;
mod json;
mod resolve;
mod template;
mod text;
mod vote;

pub use definitions::{same_site, Claimed, DefinitionError, Definitions, Name, NetworkInfo, Status};
pub use entity::{check_key, entity_id, entity_target, EntityKey, EntityScheme, KeyProblem};
pub use resolve::{NoTarget, Page, Target};
pub use text::NoTextTarget;
pub use vote::{read_vote, vote_script, Direction, Vote};
