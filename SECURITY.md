# Security

## Reporting a vulnerability

Do not open a public issue or pull request for it. Use GitHub's private
vulnerability reporting: the **Security** tab of this repository, then
**Report a vulnerability**.

Good reports for this repository: an address that gives a target it should
not, an input that stops a resolver or takes it a long time, a way past the
checks.

## What could go wrong

A vote burns coins and moves a public score, and it cannot be undone. A
mistake here, or a contribution made to deceive, could put a vote on another
item than the one the person sees.

## What protects users

- **Definitions are data.** They hold no code and no regular expression, and
  are never executed.
- **Exact hosts.** A look-alike host, a sub-domain that is not listed or an
  internationalized name gives no target.
- **One strict address reader.** `https` only; a user part, a port, an
  encoded or a repeated slash, a back-slash, a dot segment or a character
  that is not ASCII gives no target. It repairs nothing.
- **Links are never followed**, and a resolver makes no request at all.
- **An id read from a page is tied to the link.** The definition says which
  attribute holds it and what must agree with the link, and the attributes
  count on the network's own pages only. Otherwise there is no target.
- **Fail closed.** An unknown field, kind or codec refuses the whole
  definition; a doubt gives no target.
- **What a link only claims is marked.** When a site does not check that the
  name in an address owns the item, the target says so in `claimed`, and an
  app must check the author or tell the user before a vote.
- **The canonical address** is rebuilt from the target, leads back to it, and
  is what an app shows before the vote.
- **Test cases are required**, forgeries included, and a target in use cannot
  change unnoticed.
- **Apps take one exact commit** of this repository. Nothing merged here
  reaches a user until a reviewed change of the app moves to it.
- **The checks use no secret**, run on GitHub's machines only, and install
  no script of a dependency. The resolver has no dependency.

## What this does not protect against

- A definition with a wrong host or a wrong id rule that a reviewer accepts.
  This is why the hosts and the ids are what a review looks at first.
- An app that ignores `claimed`, the status of a network or the canonical
  address, or that takes the address of a page from the page's own code.
