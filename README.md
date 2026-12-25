# lotus-networks

The social networks that Lotus RANK supports, as data.

RANK is the voting system of Lotus: a vote burns coins for or against a
post, a video, a channel or a profile. Before a vote, an app must know
exactly what a link points at. This repository holds that knowledge, once
for every app: one small data file per network, with its test cases.

`https://mobile.twitter.com/Alice/status/42?s=20` → network `twitter`, post
`42` of profile `alice`. And `https://x.com@other.example/alice/status/42`
→ nothing.

## What is here

| Path | What |
|---|---|
| [`networks/`](networks/) | One folder per network: `network.json`, the definition, and `vectors.json`, its test cases |
| [`register.json`](register.json), [`REGISTER.md`](REGISTER.md) | Which number is which network in a vote, as data and as a page |
| [`spec/DEFINITION.md`](spec/DEFINITION.md) | The rules of a definition |
| [`spec/TARGETS.md`](spec/TARGETS.md) | What a vote target is, and how to choose the ids of a network |
| [`spec/ENTITIES.md`](spec/ENTITIES.md), [`entities/`](entities/) | Votes on a website or a Wikidata item: the rules, and the test cases |
| [`resolver-ts/`](resolver-ts/) | The program that turns a link into a target, in TypeScript, with no dependency |
| [`resolver-rs/`](resolver-rs/) | The same in Rust |
| [`conformance/`](conformance/) | Cases for every resolver, and the program that asks the two the same questions |
| [`kinds/`](kinds/) | The closed lists: kinds of items, reasons for a refusal |
| [`tools/`](tools/) | The checks |

## Three ways a network is supported

1. **From a link.** With a definition in this repository, a person can paste
   or share a link of the network and vote on what it points at. This is data
   only, and it is the same on a computer, on a phone and in a browser.
2. **Inside the pages.** A page module of the browser extension puts a vote
   button next to each post of the site. That is code; it is in the
   repository `lotus-extension-modules`. It points at links, and the
   definition here says what they mean.
3. **As a tab of an app.** An app shows the network in a tab of its own, with
   the votes next to the posts. That is code of the app.

You can add a network of the first kind by writing two files, with a command
that starts them and one that checks them: see
[CONTRIBUTING.md](CONTRIBUTING.md).

## For apps

An app takes this repository at one exact commit, and a new commit here
changes nothing in it until a reviewed change of the app moves that commit.

```ts
import { asWritten, loadDefinitions, permalink, resolveText, voteScript } from 'lotus-networks';
import twitter from 'lotus-networks/networks/twitter/network.json' with { type: 'json' };

const { definitions, errors } = loadDefinitions([twitter]);

const answer = resolveText(definitions, 'Look: https://x.com/Alice/status/42?s=20');
if (answer.result === 'target') {
    const { target } = answer;       // { network: 'twitter', number: 1, kind: 'post', profile: 'alice', post: '42', claimed: ['profile'] }
    permalink(definitions, target);  // 'https://x.com/alice/status/42', to show before the vote

    const network = definitions.networks.find((n) => n.id === target.network);
    const checked = !asWritten(definitions, target) || await authorConfirmed(target);  // yours: see the rules below
    if (network?.status === 'active' && checked) voteScript(target, 'for');         // the bytes of the vote
}
```

On a few networks the link holds a name and only the page has the permanent
number. An app that shows the page reads the attributes the definition names
(`attributes` of the network) from the element a page module points at, and
passes them with the address of the page. Without them, or on a page of another
site, the answer is `needs_lookup`
([how](spec/DEFINITION.md#an-id-that-only-the-page-has)).

```ts
resolve(definitions, 'https://t.me/example_channel/4242', {
    address: location.href,
    attributes: {
        'data-post': element.getAttribute('data-post'),
        'data-view': element.getAttribute('data-view'),
    },
});
```

Rules every app follows:

- **Offer a new vote only on a network whose status is `active`**
  (`definitions.networks`). `reserved` is for test networks; a `frozen`
  network shows its scores and takes no new votes.
- **Show the address from `permalink` before the vote**, and open that one.
- **The author can be only "as written in the link"** (`asWritten`, the parts
  are in `claimed`). On X, `x.com/bob/status/42` opens post 42 whoever wrote it,
  so the link may name the wrong author. The app confirms the author, from the page or by a
  look-up of its own; or its review says plainly that the author comes from
  the link and was not checked, and such a vote is never sent in one click.
  An app that can do neither shows the score and no vote button
  ([the full rule](spec/DEFINITION.md#what-an-app-does-with-a-claimed-target)).
- **An address of a known network without a target is not a vote on the
  site.** `x.com/home` gives `no_match`, and no vote at all.
- **Never follow a link** to find its target.
- **Give definitions that are not from this repository as the second list**,
  `loadDefinitions(ours, theirs)`: they never take the place of one of ours, and
  what they say about their site is not relied on: every item stays "as written"
  ([how](spec/DEFINITION.md#definitions-kept-elsewhere)).

The resolver is TypeScript source without a build step. Node.js 22.18 or
later runs it as it is from a copy of this repository; a bundler such as
esbuild or Vite takes it from anywhere. The TypeScript compiler needs the
option `allowImportingTsExtensions`.

In Rust, `lotus-networks` is a crate without unsafe code. It reads JSON with
`serde_json`; the rest is the standard library. The second list is
`Definitions::load_with_outside(ours, theirs)`.

```rust
use lotus_networks::{vote_script, Definitions, Direction};

let (definitions, errors) = Definitions::load(&[include_str!("networks/twitter/network.json")]);
if let Ok(target) = definitions.resolve_text("Look: https://x.com/Alice/status/42?s=20") {
    definitions.permalink(&target);        // Some("https://x.com/alice/status/42")
    definitions.as_written(&target);       // true: the app confirms the author first
    vote_script(&target, Direction::For);  // the bytes of the vote
}
```

The two resolvers give the same answers. `npm run agree` shows it: it asks both
the cases of every network, the definitions with a mistake, and random questions
(`-- --count 1000000 --seed 2` for more and other ones). It needs cargo.

## Websites and Wikidata items

A vote can also be on a website, or on anything with an item in Wikidata. That
needs no definition: the rules are the same for every site
([spec/ENTITIES.md](spec/ENTITIES.md)).

```ts
import { entityKey, entityTarget, voteScript } from 'lotus-networks';

entityKey(definitions, 'https://www.wikidata.org/wiki/Q243');    // { key: 'wd:Q243', scheme: 'wd', page: false }
entityKey(definitions, 'https://m.x.com/alice');                 // null: on the site of a network
const site = entityKey(definitions, 'https://www.example.com');  // { key: 'dns:example.com', scheme: 'dns', page: false }
const target = site && entityTarget(site.key);                   // { network: 'entity', number: 6, kind: 'entity', profile: '2wdfizeo7qbypvkv6lp25a4p74', … }
if (target) voteScript(target, 'for');
```

Ask `resolve` first. With `page: true` the address is one page of the site, and a
vote would count for the whole site: ask the user before. What else an app does,
for articles of Wikipedia and for merged items:
[spec/ENTITIES.md](spec/ENTITIES.md#what-an-app-does).

## Versions

A definition has a format number, `spec`. A resolver refuses a format it does
not know, and keeps the other networks.

| Repository | `spec` | Used by |
|---|---|---|
| `main` | 1 | no release yet |

## License

MIT, see [LICENSE](LICENSE).
