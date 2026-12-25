# Contributing

You can add a social network to Lotus RANK with two data files. You need
Node.js 22.18 or later and git; no account with us, no coins, no key.

Write everything in English. Users see the brand name of the network, which
is the same in every language; the words around it ("post", "video", why a
link is refused) are in the apps already, so there is nothing to translate.

## From an idea to a merged network

### 1. Open the issue "New network"

One network per issue. Say what can be voted on, and give real addresses for
each kind of item, and the id you would give the network (`a-z`, `0-9` and
dashes, such as `example`). You can go on while you wait: a maintainer confirms
the id, and it is easy to change until the merge.

A network is accepted on mechanical grounds only:

- its items have **public addresses** that carry a **permanent id**;
- the ids fit in a vote ([spec/TARGETS.md](spec/TARGETS.md));
- its hosts are not those of another network here;
- the checks pass.

What people publish there plays no part. RANK does not moderate.

### 2. Collect addresses

Before writing anything, open the network and note:

- the address of an item and of a profile, on the desktop site and on the
  mobile site. Open the same item on each host: what one host shows, another may
  not;
- **what the Share button gives**, in the browser and in the Android and iOS
  apps;
- the pages of the site itself. When one looks like a profile (`/login` next to
  `/alice`), its name goes in `not`, and its address in the `none` cases. Lists and searches can go in `refuse`, with
  the reason `not_an_item`;
- the short links it hands out. If they are on a host of the network's own, that
  host goes in `hosts`, its addresses go in `refuse` with the reason
  `short_link`, and the entries of `targets` list the other hosts in `host`.

If the address holds a name that can change hands, look for the permanent id
next to the item, or on the profile's page, in the source of the page. When an
attribute has it (`data-…`), an app that shows the page can use it, if the same
element also says which profile it belongs to:
[An id that only the page has](spec/DEFINITION.md#an-id-that-only-the-page-has).
From the link alone such an address stays refused, with `needs_lookup`.

### 3. Does the site check that the name in the link owns the item?

Many addresses hold a name and an item id: `x.com/alice/status/42`. **Take a
real link and replace the name by another real name.** Then open it.

- The same item opens, or the site sends you to the right name: the site does
  not enforce the name. Write `"claimed": ["profile"]`.
- The site answers an error: write `"claimed": [], "bound": "site_refuses"`.
- The number means another item under the other name, because each profile
  counts its own items: write `"claimed": [], "bound": "scoped"`.
- The address holds no name, or no item: write `"claimed": []`.

The question is the same when the name and the item are both in `profile`.

Try it signed out, and with two different items. When you are not sure, write
`["profile"]`: then an app checks the author or tells the user that the link
was not checked. The checks refuse a definition that leaves the question
open.

### 4. Write the two files

Fork the repository on GitHub, then:

```sh
git clone https://github.com/<your account>/lotus-networks
cd lotus-networks
npm ci --ignore-scripts
git switch -c add-<id>
npm run new-network -- <id> <host>
```

The last command writes a first version of both files, for addresses of the
form `https://<host>/<name>/<number>`. Change them to match the network:

- `networks/<id>/network.json`, the definition. Every field is explained in
  [spec/DEFINITION.md](spec/DEFINITION.md). Look at a network that is like
  yours: [youtube](networks/youtube/network.json) when an item address
  has no author, [twitter](networks/twitter/network.json) when it has one,
  [telegram](networks/telegram/network.json) when profiles are numbers.
- `networks/<id>/vectors.json`, the test cases. The groups are listed under
  [Test cases](spec/DEFINITION.md#test-cases). Write what **should** happen,
  from the real addresses, not what the program answers.

The new files leave out one field on purpose, `claimed` of the post: it is your
answer to step 3. The check fails until you give it, in both files. When the
answer is not `[]`, `vectors.json` also needs the group `claimed`.

The kind of an item comes from a [closed list](kinds/kinds.json). Take the
closest: a picture is a `post`.

While it has no number, a network has `"status": "proposed"` and
`"byte": null`, and needs no `chain` group.

Then run `npm run register`, once and after each change of the hosts: it adds
your network to `register.json` and `REGISTER.md`, without a number.

Rules for the content:

- **No target rather than a wrong target.** When an address could mean two
  things, refuse it. A missing target is a small nuisance; a vote on the
  wrong item cannot be undone.
- **Ids come from the address**, or from an attribute of the page with
  `page_id`; never from a text and never from a request.
- **Exact hosts only**, and only hosts that you saw the network use.
- **Invented examples only**: names such as `alice` and `bob`, invented
  numbers. No real person's name, handle or id, in any file.

### 5. Run the one command

```sh
npm run check
```

It checks the shape of your files, that no other network has your hosts,
every test case, and that a target leads to its address and back. It says
which case failed and what came out instead. `npm run networks` checks the
networks only and is quicker while you write. The same checks run on your pull
request.

### 6. Open the pull request

One network per pull request, with the number of its issue. Sign off each
commit, which states that you may contribute it under the license of this
repository ([Developer Certificate of Origin](https://developercertificate.org)):

```sh
git add networks/<id> register.json REGISTER.md
git commit -s -m "Add Example: posts and profiles"
git push -u origin add-<id>
```

Checks of a first pull request start when a maintainer allows them.

## What the review looks at

- The hosts, one by one, against the network's own pages.
- The answer to "does the site check the name?", tried again on the site.
- The ids: permanent, one spelling, no two items on one target.
- The `forgery` cases: would a deceiving address of this network pass?
- That the definition is as small as it can be.

One maintainer reviews a definition. Two do when a number is assigned or
when a target of an existing network changes.

## After the merge

A new network is `proposed`. It gets a number, and it becomes `active` in the
change that ships a node release showing its votes: see "States" in
[REGISTER.md](REGISTER.md). A later release of each app takes that commit, and
people can vote from the links of the network. A definition alone puts no button inside the site's pages:
that is a page module, in the repository `lotus-extension-modules`.

## A definition in your own repository

A module for Lotus Desktop can carry the definition of its network. Check it
with a copy of this repository; nothing is written:

```sh
node ../lotus-networks/tools/check.ts <folder with network.json and vectors.json>
```

What differs: [Definitions kept elsewhere](spec/DEFINITION.md#definitions-kept-elsewhere).

## Changing a network

- **Add a missing address**: add the case that fails today, then change the
  definition. When a case says today that the address gives no target, change
  the case and list it under `breaking` with the reason. For an address that has
  no case yet there is nothing to list: the checks name it to the reviewers.
- **Change what an address means**: votes may already name the old target,
  and they cannot be moved. The checks refuse it unless the case is listed
  under `breaking` with the reason ([Changes](spec/DEFINITION.md#changes)).
- An entry of `breaking` is for one change. Remove the ones you find there.

## Changing the rules, the resolvers or the checks

Open an issue before any code. These parts decide what every app votes on;
the maintainers write them, with two reviews. A new kind, reason or codec is
such a change: apps need the words for it in every language first.

A rule changes in [spec/DEFINITION.md](spec/DEFINITION.md) first, then in both
resolvers. `npm run agree` compares them on the cases and on random questions; it
needs [Rust](https://rustup.rs). When it shows a difference, put the question in
`conformance/corpus.json` before the correction; a rule that needs another
definition to be seen gets one in `conformance/good-definitions.json`, with its
answers.

## Vulnerabilities

Not in a public issue: see [SECURITY.md](SECURITY.md).

## License

By contributing you agree that your contribution is under the MIT license of
this repository ([LICENSE](LICENSE)).
