//! The strict address reader (spec/DEFINITION.md, "Reading an address").
//! It repairs nothing: any doubt is a bad address.

const ADDRESS_MAX: usize = 2048;

/// An address cut at its host. The rest is read only when a network has the host.
pub(crate) struct Link<'a> {
    pub host: String,
    pub rest: &'a str,
}

/// The path and the query of an address on a known host.
pub(crate) struct Location<'a> {
    pub path: Vec<&'a str>,
    query: Vec<(&'a str, &'a str)>,
    /// A parameter name holds a percent sign, so it could be any name in disguise.
    pub hidden_name: bool,
}

/// Letters, digits and dashes, with no dash at either end.
pub(crate) fn is_label(label: &str) -> bool {
    !label.is_empty() && !label.starts_with('-') && !label.ends_with('-') && label.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

impl<'a> Link<'a> {
    pub fn read(text: &'a str) -> Option<Self> {
        if text.len() > ADDRESS_MAX || !text.bytes().all(|b| b.is_ascii_graphic() && b != b'\\') {
            return None;
        }
        let (scheme, after) = text.split_at_checked(8)?;
        if !scheme.eq_ignore_ascii_case("https://") {
            return None;
        }
        let (host, rest) = after.split_at(after.find(['/', '?', '#']).unwrap_or(after.len()));
        let host = host.to_ascii_lowercase();
        host.split('.').all(is_label).then_some(Link { host, rest })
    }
}

impl<'a> Location<'a> {
    /// `rest` is what follows the host.
    pub fn read(rest: &'a str) -> Option<Self> {
        let before_fragment = rest.split('#').next().unwrap_or("");
        let (path, search) = before_fragment.split_once('?').map_or((before_fragment, None), |(p, s)| (p, Some(s)));
        let mut segments: Vec<&str> = path.split('/').skip(1).collect(); // nothing stands before the first slash
        if segments.last() == Some(&"") {
            segments.pop(); // one slash at the end
        }
        if segments.iter().any(|s| s.is_empty() || *s == "." || *s == ".." || s.contains('%')) {
            return None;
        }
        let query: Vec<_> = search.into_iter().flat_map(|s| s.split('&')).map(|pair| pair.split_once('=').unwrap_or((pair, ""))).collect();
        let hidden_name = query.iter().any(|(name, _)| name.contains('%'));
        Some(Location { path: segments, query, hidden_name })
    }

    pub fn has(&self, name: &str) -> bool {
        self.query.iter().any(|(n, _)| *n == name)
    }

    /// No parameter has another name than this one.
    pub fn only(&self, name: &str) -> bool {
        self.query.iter().all(|(n, _)| *n == name)
    }

    /// The value of a parameter that is there exactly once.
    pub fn once(&self, name: &str) -> Option<&'a str> {
        let mut values = self.query.iter().filter(|(n, _)| *n == name).map(|(_, v)| *v);
        values.next().filter(|_| values.next().is_none())
    }
}
