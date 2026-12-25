//! From an address to a vote target and back.
use crate::{
    address::{Link, Location},
    definitions::{Claimed, Definitions, Entry, Form, Network, Refusal, Shape, ITEMS, NEEDS_LOOKUP},
    fields::read_field,
    template::{fill, matches, value_of, Piece, Values},
};

/// What a vote is on.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Target {
    /// The id of the definition.
    pub network: String,
    /// The number of the network in a vote; None until one is assigned.
    pub number: Option<u8>,
    /// "post", "profile", "video", ...
    pub kind: String,
    /// As it is written on the chain.
    pub profile: String,
    /// The item: the number a vote carries.
    pub post: Option<u64>,
    /// The parts the address only states and the site does not enforce. Not
    /// empty: check them, or say so to the user, before a vote
    /// (spec/DEFINITION.md, "Claimed parts").
    pub claimed: Vec<Claimed>,
}

/// Why an address leads to no target.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum NoTarget {
    /// A well-formed address on a host of no definition.
    NotANetwork,
    /// A host of this network, and nothing its definition describes.
    NoMatch {
        /// The id of the network.
        network: String,
    },
    /// A known address shape that cannot be a target.
    Refused {
        /// The id of the network.
        network: String,
        /// One of the reasons of `kinds/reasons.json`.
        reason: String,
    },
    /// Not an https address, or one that could deceive.
    BadAddress,
}

/// ONE element of the page an app shows (spec/DEFINITION.md, "An id that only
/// the page has"). The app reads both fields itself; a page module only
/// points at the element.
#[derive(Clone, Copy, Debug)]
pub struct Page<'a> {
    /// The address of the page the element is on. On a page of another site the attributes count for nothing.
    pub address: &'a str,
    /// The attributes of the element, by name: those of [`NetworkInfo::attributes`](crate::NetworkInfo) that it has. One that is there twice counts for nothing.
    pub attributes: &'a [(&'a str, &'a str)],
}

const ATTRIBUTE_MAX: usize = 4096;

impl Network {
    /// Whether the page is one of the network itself: anyone can write the attributes anywhere else.
    fn shows(&self, page: &Page) -> bool {
        Link::read(page.address).is_some_and(|l| self.info.hosts.contains(&l.host) && Location::read(l.rest).is_some())
    }

    /// The address has a parameter that another entry reads as an id: it names two things, and the site may open either.
    fn names_another(&self, shape: &Shape, at: &Location) -> bool {
        !self.params.is_empty() && (at.hidden_name || self.params.iter().any(|p| at.has(p) && !shape.query.iter().any(|(name, _)| name == p)))
    }

    fn target(&self, form: &Form, values: &Values, claimed: &[Claimed]) -> Option<Target> {
        let post = match &form.post {
            None => None,
            Some(p) => Some(p.codec?.encode(value_of(values, p)?)?),
        };
        let profile = fill(&form.profile, values)?;
        Some(Target { network: self.info.id.clone(), number: self.info.number, kind: form.kind.clone(), profile, post, claimed: claimed.to_vec() })
    }
}

impl Shape {
    fn read(&self, link: &Link, at: &Location) -> Option<Values> {
        let length = if self.more { at.path.len() >= self.path.len() } else { at.path.len() == self.path.len() };
        if !length || !self.hosts.contains(&link.host) || (!self.query.is_empty() && at.hidden_name) {
            return None;
        }
        let mut values = Values::new();
        let all = self.path.iter().zip(&at.path).all(|(t, segment)| matches(t, segment, &mut values))
            && self.query.iter().all(|(name, t)| at.once(name).is_some_and(|value| matches(t, value, &mut values)));
        all.then_some(values)
    }
}

impl Refusal {
    fn applies(&self, link: &Link, at: &Location) -> bool {
        self.shape.read(link, at).is_some() && (self.params.is_empty() || at.hidden_name || self.params.iter().any(|p| at.has(p)))
    }
}

impl Entry {
    /// Whether the element says what the entry needs; the parts it gives are added to `values`.
    fn element(&self, page: &Page, values: &mut Values) -> bool {
        self.page.iter().all(|r| {
            let mut held = page.attributes.iter().filter(|(name, _)| *name == r.attr).map(|(_, text)| *text);
            let (Some(text), None) = (held.next(), held.next()) else { return false };
            text.len() <= ATTRIBUTE_MAX
                && match &r.field {
                    None => matches(&r.is, text, values),
                    Some(field) => read_field(text, field).is_some_and(|n| matches(&r.is, &n, values)),
                }
        })
    }
}

impl Form {
    /// The parts of a target of this form, or None when the form cannot have made it.
    pub(crate) fn parts(&self, profile: &str, post: Option<u64>) -> Option<Values> {
        let mut values = Values::new();
        if !matches(&self.profile, profile, &mut values) || fill(&self.profile, &values)? != profile {
            return None;
        }
        match (&self.post, post) {
            (None, None) => {}
            (Some(p), Some(n)) => {
                let id = p.read(&p.codec?.decode(n)?)?;
                values.push((p.clone(), id));
            }
            _ => return None,
        }
        Some(values)
    }
}

impl Target {
    pub(crate) fn same_item(&self, other: &Target) -> bool {
        (&self.network, &self.kind, &self.profile, self.post) == (&other.network, &other.kind, &other.profile, other.post)
    }

    /// Two readings of one item: the item with every claim of both. Two items: None.
    pub(crate) fn merge(mut self, other: Target) -> Option<Target> {
        if !self.same_item(&other) {
            return None;
        }
        self.claimed.extend(other.claimed);
        self.claimed.sort();
        self.claimed.dedup();
        Some(self)
    }
}

impl Definitions {
    /// Where an address leads.
    pub fn resolve(&self, address: &str) -> Result<Target, NoTarget> {
        self.find(address, None)
    }

    /// The same, with an element of the page the address is on. It is only
    /// for an address that has a name and not the permanent id: it can turn
    /// the refusal "needs_lookup" into a target, and changes no other answer.
    /// When two entries read two ids from the page, that refusal stays.
    pub fn resolve_on_page(&self, address: &str, page: &Page) -> Result<Target, NoTarget> {
        self.find(address, Some(page))
    }

    fn find(&self, address: &str, page: Option<&Page>) -> Result<Target, NoTarget> {
        let link = Link::read(address).ok_or(NoTarget::BadAddress)?;
        let net = self.by_host.get(&link.host).and_then(|&i| self.networks.get(i)).ok_or(NoTarget::NotANetwork)?;
        let at = Location::read(link.rest).ok_or(NoTarget::BadAddress)?;
        let refused = |reason: &str| NoTarget::Refused { network: net.info.id.clone(), reason: reason.to_owned() };

        // The page can answer a look-up, and no other refusal, wherever it stands in the list.
        let reasons: Vec<&str> = net.refuse.iter().filter(|r| r.applies(&link, &at)).map(|r| r.reason.as_str()).collect();
        if let Some(reason) = reasons.iter().find(|r| **r != NEEDS_LOOKUP) {
            return Err(refused(reason));
        }
        let looked_up = !reasons.is_empty();
        let page = page.filter(|p| net.shows(p));
        let mut needs_lookup = looked_up;
        let mut found: Option<Target> = None;
        let mut alone = false; // found without the page
        for entry in &net.targets {
            if alone && !entry.page.is_empty() {
                break; // a target by itself: the page changes nothing
            }
            if (looked_up && entry.page.is_empty()) || net.names_another(&entry.shape, &at) {
                continue;
            }
            let Some(mut values) = entry.shape.read(&link, &at) else { continue };
            if !entry.page.is_empty() {
                needs_lookup = true;
                if !page.is_some_and(|p| entry.element(p, &mut values)) {
                    continue;
                }
            }
            let Some(target) = net.target(&net.forms[entry.form], &values, &entry.claimed) else { continue };
            found = match found {
                None => Some(target),
                Some(before) => before.merge(target),
            };
            if found.is_none() {
                break; // two entries say two things
            }
            alone = entry.page.is_empty();
        }
        match found {
            Some(target) => Ok(target),
            None if needs_lookup => Err(refused(NEEDS_LOOKUP)),
            None => Err(NoTarget::NoMatch { network: net.info.id.clone() }),
        }
    }

    /// Whether the author in a target is only "as written in the link", so
    /// that an app confirms it, or says so, before a vote: something is
    /// claimed, or the definition is from outside and the target is an item
    /// or has more than one part (spec/DEFINITION.md, "Definitions kept
    /// elsewhere").
    pub fn as_written(&self, target: &Target) -> bool {
        let form = self.networks.iter().find(|n| n.info.id == target.network).and_then(|n| Some((n, n.forms.iter().find(|f| f.kind == target.kind)?)));
        let Some((net, form)) = form else { return true };
        let parts = form.profile.iter().filter(|p| matches!(p, Piece::Part(_))).count() + usize::from(form.post.is_some());
        !target.claimed.is_empty() || (net.info.outside && (parts > 1 || ITEMS.contains(&form.kind.as_str())))
    }

    /// The one address of a target, to show and to open; None when there is
    /// none. It always leads back to the same target.
    pub fn permalink(&self, target: &Target) -> Option<String> {
        let net = self.networks.iter().find(|n| n.info.id == target.network)?;
        let form = net.forms.iter().find(|f| f.kind == target.kind)?;
        let address = fill(&form.permalink, &form.parts(&target.profile, target.post)?)?;
        self.resolve(&address).is_ok_and(|back| back.same_item(target)).then_some(address)
    }
}
