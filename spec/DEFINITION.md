# Network definitions, spec 1

This text says what a file `networks/<id>/network.json` means. It is
normative: a resolver that gives another answer than this text is wrong.

- [What a definition does](#what-a-definition-does)
- [The file](#the-file)
- [Parts](#parts)
- [Templates](#templates)
- [Targets](#targets)
- [Claimed parts](#claimed-parts)
- [An id that only the page has](#an-id-that-only-the-page-has)
- [Refused addresses](#refused-addresses)
- [Reading an address](#reading-an-address)
- [The answer](#the-answer)
- [The address of a target](#the-address-of-a-target)
- [Links in a text](#links-in-a-text)
- [Votes read from the chain](#votes-read-from-the-chain)
- [Test cases](#test-cases)
- [Changes](#changes)
- [Definitions kept elsewhere](#definitions-kept-elsewhere)

## What a definition does

A definition turns an address of a social network into a RANK target, the
thing a vote is on ([TARGETS.md](TARGETS.md)). It is data: no code and no
regular expression. The answer depends on the address, the definition and, for
a few networks, one element of the page the link was on. Nothing is requested from the network, and a link is never followed.

One rule stands above the others: **no target rather than a wrong target.**
A vote cannot be undone or moved. Whenever an address leaves a doubt, there
is no target.

## The file

| Field | Content |
|---|---|
| `spec` | `1` |
| `id` | The id of the network and the name of its folder: `a-z`, `0-9` and single dashes, at most 32 characters. It never changes. |
| `name` | The brand name: one text, or an object with one text for each of `en fr de es it ru zh fil tl ceb id`. One text is right for nearly every network. At most 64 characters, none of them invisible: no control, filler, joiner, variation selector or tag, and no space but the plain one. It never looks like the name or a host of another network, also with letters that look the same (`TeIegram` with a capital i). |
| `status` | `proposed`, `reserved`, `active` or `frozen` ([REGISTER.md](../REGISTER.md)). |
| `rank` | `name`: the name of the network in RANK. `byte`: its number in [register.json](../register.json), or `null` (only while `proposed`). `named_from`: a Lotus release from which nodes know the name, or `null`. `layout`: `"plain"`. |
| `hosts` | The exact host names, in lower case. No wildcard, no port. A host belongs to one network only. |
| `vars` | The named [parts](#parts) of the addresses. |
| `targets` | The address shapes that are [targets](#targets). |
| `refuse` | The address shapes that are [refused with a reason](#refused-addresses). `[]` when there are none. |
| `permalink` | For each kind, [the one address](#the-address-of-a-target) of a target. |

Every field is required. **An unknown field, `spec`, kind, codec or reason
refuses the whole definition**; the other networks keep loading. Two
definitions that claim the same host, id, number or RANK name are both
refused. Whatever is wrong in one definition, and however large it is, the others
load.

The file is JSON in UTF-8, without a byte order mark, and so are the test cases and the
register. **What two readers could understand differently refuses the whole file**: a
name that stands twice in one object, also when one of the two is written with an escape,
half of a surrogate pair, a number too large for a reader, and more than 127 brackets one
in the other. Many readers keep the last of two values without a word, so a person would
see one and an app use the other. Write every number with digits only: some programs read
`1.0` and `1e0` as `1`, others refuse the file. An app that parses the file itself, and hands over the
value, makes this check before. [one-meaning.json](../conformance/one-meaning.json) holds
the cases for every program.

A definition has at most 64 hosts, 64 parts, 64 entries in `targets` and 64 in
`refuse`; a part at most 256 words in `not`; an address shape at most 16 segments
and 8 parameters; a `page_id` at most 8 checks.

[network.schema.json](network.schema.json) describes the same shape for
editors and tools.

## Parts

A part is a piece of an address that varies, such as a handle or a number.

| Field | Content |
|---|---|
| `chars` | The characters it may hold, for example `"A-Za-z0-9_"`. Ranges inside `A-Z`, `a-z` and `0-9`, and the characters `- . _ ~ @ : +`. A dash that means itself comes last. This is a list of characters, not a regular expression. |
| `min`, `max` | Its length, from 1 to 64. |
| `case` | `"lower"`: the network does not tell upper case from lower case, so A to Z become a to z. `"exact"`: the text is kept as it is. |
| `prefix` | Optional. What it always starts with; counted in the length. |
| `not` | Optional. Values that are not this part, in lower case: the network's own pages, such as `login`. Compared without regard to case. |
| `codec` | Optional, and not together with `prefix`. How the id is packed into 8 bytes. A `post` needs one. For a number in a profile, `u64` is useful too: it refuses leading zeros, so that the number has one spelling. |

A codec is exact in both directions: an id that does not come back
unchanged after packing and unpacking is not an id, and the address gives no
target. The number 0 is no id. The case is folded first: with `"lower"`, an
upper-case id is read as its lower-case form.

| Codec | Text | `chars`, `min`, `max`, `case` |
|---|---|---|
| `u64` | A decimal number below 2^64, no leading zero | digits, at most 20 |
| `base36-u64` | A number in base 36 (`0-9a-z`), below 2^64, no leading zero | `0-9a-z`, at most 13, `lower` |
| `base64url8` | 11 characters of `A-Za-z0-9-_` that hold exactly 8 bytes: the last two bits are zero | 11, `exact` |
| `tid-u64` | 13 characters of `234567a-z`, five bits each; the top bit of the 64 is zero | 13, `exact` |

A part that no address shape uses is an error.

## Templates

A template is fixed text with parts in braces: `@{name}`, `v:{video}`,
`{group}:{user}`. A template matches a whole text or nothing.

- Fixed text is made of `A-Z a-z 0-9 - . _ ~ @ : +` and means itself.
- A part comes at most once in one address shape.
- After a part comes the end, or fixed text whose first character the part
  cannot contain. So there is at most one way to read a text.

## Targets

Each entry of `targets` is one address shape and the target it gives.

| Field | Content |
|---|---|
| `kind` | What the item is, from the closed list [kinds.json](../kinds/kinds.json). Apps hold the words for it in every language. |
| `host` | Optional. Only on these hosts of the network. Needed when another host of the network is for short links. |
| `path` | The segments of the path, one template each. |
| `query` | Optional. Parameters that must be there, once each, and the template of their value. |
| `more` | Optional, `true`: more segments may follow, and are ignored. |
| `page_id` | Optional. The permanent id is not in the address: see [An id that only the page has](#an-id-that-only-the-page-has). |
| `profile` | The profile of the target: a template of parts of the address, at most 64 characters. Its fixed text may also hold `/`. |
| `post` | Optional. The item of the target: one part with a codec. |
| `claimed` | Required, also when empty: see [Claimed parts](#claimed-parts). |
| `bound` | Why nothing is claimed: see [Claimed parts](#claimed-parts). |

All entries of one kind have the same `profile` and the same `post`: a
target of a kind is written in one way, whatever address it came from.

**One text is never the profile of two kinds.** The chain has the profile and the
post of a vote, and not its kind; and a vote on a post counts for its profile
too. So no text may fit the `profile` of two kinds: `{user}` and `c:{group}` are
apart when a user name holds no colon, `{user}` and `{group}` are not. Reserved
words (`not`) and codecs do not keep two kinds apart. There is one exception, an
account and what it posts: a kind with a `post` and a kind without one may have
the same `profile`, written the same way. Any other definition with two such
kinds is refused.

**A part of the address that is not in the target** changes nothing, by
definition: addresses that differ only there are one target. That is right for a
title in front of the number, and wrong for a number that the site uses. The
check asks for a `same` group that shows two values of it.

**An address that names two things gives no target.** When an entry reads a
parameter, such as `v` in `https://www.youtube.com/watch?v=…`, an address of
another entry that has this parameter too is not matched:
`https://youtu.be/<one video>?v=<another>` could be either of them. This holds for
every parameter that any entry of `targets` names, whatever its value. In such a
network, a percent sign in the name of any parameter gives no match on any entry:
`%76` is another way to write `v`.

When two entries match one address, they must give the same target (every
claim of both is kept); otherwise there is no target. The order of the
entries does not matter. An entry that needs [the page](#an-id-that-only-the-page-has)
is asked only when no other entry gives a target.

**An item whose address has no author** goes in the profile place, behind a
fixed text that no profile of the network can start with: `v:{video}`. A `post`,
`message` or `video` without a `post` whose profile is one part and nothing else
is refused: the vote would read as one on an account.

## Claimed parts

Some sites ignore a part of their own addresses. `x.com/bob/status/42`
opens post 42, whoever wrote it: the site looks at the number only. A target
built from that address says "Bob" because the link says so, and anyone can
write a link. A vote on a post also counts for its profile, so the wrong
person could be credited or blamed.

`claimed` is the list of the parts of the target, `"profile"` or `"post"`,
that **the address only states and the site does not enforce**. `[]` says
that every part is bound. An entry whose target has two parts or more (a
profile and a post, or a profile such as `{user}/{number}`) and that claims
nothing must say why, in `bound`:

| `bound` | Meaning |
|---|---|
| `scoped` | The item id only exists inside that profile. The message number of a chat is an example: in another chat it is another message. |
| `site_refuses` | The site answers an error when the two parts do not belong together. |

The claims of an address go with its target. The resolver does not check
them, drop them or guess: `x.com/alice/status/42` and `x.com/bob/status/42`
are two targets, both marked `["profile"]`.

### What an app does with a claimed target

A target whose `claimed` is not empty is "as written in the link". An app
that offers a vote on it must do one of these:

1. **Confirm the claimed part**, from the page (the item's own author link,
   read by reviewed code, where the item's own link and its header agree) or
   by a look-up the app makes itself. When the confirmed value differs from
   the claim, the app uses the confirmed target, or offers no vote.
2. **Say so before the vote**: the review of the vote shows plainly that the
   author comes from the link and was not checked, with the canonical address
   to open. Such a vote is never sent by a one-click or quick path.

An app that can do neither shows the score and no vote button.

## An id that only the page has

On some networks a link holds a name that can change hands, and only the
site's page has the permanent number. `https://t.me/example_channel/4242`
names a channel by its name; the page `https://t.me/s/example_channel` has the
number of the channel in an attribute of each message.

From the link alone, such an address gives no target: it is refused with
`needs_lookup`. An app that has the page open can also give the resolver the
address of the page and the attributes of **one element** of it. `page_id`, in an entry of `targets`, says
which attributes, and what must hold:

```json
"page_id": {
  "attr": "data-view", "decode": "base64url-json", "field": "c", "is": "-{chat}",
  "checks": [
    { "attr": "data-post", "is": "{name}/{message}" },
    { "field": "p", "is": "{message}" }
  ]
}
```

| Field | Content |
|---|---|
| `attr` | The attribute that holds the id: `data-` and lower-case letters, digits and dashes. |
| `decode` | `text`: the attribute as it is. `base64url-json`: base64url of a JSON object. |
| `field` | With `base64url-json`: the field of the object that holds the id. |
| `is` | A [template](#templates) of the value. It holds the part of the profile that the address lacks. |
| `checks` | What ties the element to the link. Each one names another attribute (`attr`), read as text, or another field of the same object (`field`), and the template it must match (`is`). |

A part has **one value** in the address, the id and the checks together. In
the example, `{name}` and `{message}` are in the link and in `data-post`, so the
element is the message that the link names; `{message}` is in `data-view` too, so
the two attributes are about one message.

The attributes can also be plain text, and the target a profile. For a page
`https://example.com/@alice` that holds
`<section data-owner="alice" data-owner-id="1234567">`:

```json
{
  "kind": "profile", "path": ["@{name}"],
  "page_id": {
    "attr": "data-owner-id", "decode": "text", "is": "{user}",
    "checks": [{ "attr": "data-owner", "is": "{name}" }]
  },
  "profile": "{user}", "claimed": []
}
```

The refusal comes with the entry: without the page, its address gives
`needs_lookup`, and no entry of `refuse` is needed for it.

- **Every part of the address must be in a check**, the number of the post
  included, and the address has at least one part. The element of another item can
  never lend its id.
- The `post` comes from the address, never from the page.
- The kind has another entry without `page_id`: the address its permalink
  leads to.
- `more` cannot be used with `page_id`. `claimed` and `bound` are answered as
  for any entry; what the page and its checks give is not claimed.

**The element must be on a page of the network itself.** Anyone can write such
attributes in a page of their own. So the attributes count only when the
address of the page [reads](#reading-an-address) as an address on one of the
`hosts` of the network.

If the page is another one or its address is missing, if an attribute is
missing, does not read as it should, or does not agree with the link, the
answer stays `needs_lookup`. It also stays when two entries with a `page_id` match
the link and the element, and give two targets. Attributes change no other
answer: an address that another entry reads as a target without the page, or that
is refused for another reason, stays what it is.

An attribute has at most 4096 characters. **`base64url-json`** is read
strictly: base64url without padding; printable ASCII without a back-slash; one
object without spaces, of at most 32 fields, no name twice; values that are
texts, `true`, `false`, `null` or whole numbers. Anything else, such as an
object inside the object, and nothing of it is read. `field` finds whole
numbers only, from -(2^53-1) to 2^53-1. A number written as a text is not a
number.

What the app does:

1. It reads the address of the page and the attributes itself. A page module
   points at the element and gives no value. The names of the attributes are
   in `attributes` of the loaded network.
2. It takes the attributes from one element, and the address from the page (or
   the frame) that holds this element.
3. It takes the answer for this element as final. When that is `needs_lookup`, it
   does not try other elements of the page until one gives a target: the user
   pointed at this one.

## Refused addresses

Each entry of `refuse` has a `path`, optionally `host` and `more`, and a
`reason` from the closed list [reasons.json](../kinds/reasons.json). It
lets an app say why a known address gives no target, instead of "unknown
link". A host for short links is one of the `hosts` of the network, with an
entry such as
`{ "host": ["exm.example"], "path": ["{code}"], "reason": "short_link" }`. With `query`, a list of parameter names, the entry is only for
addresses that have one of these parameters, whatever its value: in
`t.me/c/1234567890/4242?comment=7` the link means a comment, not the message.

Refusals are looked at first: an address that matches one gives no target,
whatever `targets` says. When several match, a reason other than `needs_lookup`
stands above it, and the first of those is the answer: a comment stays refused
with the page open. When `needs_lookup` is the only reason, an entry with a
`page_id` can still give a target.

| Reason | Use |
|---|---|
| `short_link` | A short link: where it leads is only known by following it. |
| `no_author` | The address has the item but not its author, and the target needs the author. |
| `needs_lookup` | The address has a name that can change hands, not the permanent id. |
| `not_an_item` | A list, a search, a sign-in page: not one item. |

## Reading an address

The reader repairs nothing. Browsers accept much more than this; an address
they would repair is a bad address here.

1. The address has at most 2048 characters, all of them printable ASCII
   without a space (0x21 to 0x7E), and no back-slash.
2. It starts with `https://`, in upper or lower case.
3. The host is everything up to the first `/`, `?` or `#`: letters, digits
   and dashes between single dots, no dash at the start or the end of a
   label. So a user part, a port, a final dot, brackets or an encoded
   character make a bad address.
4. In lower case, the host is exactly one of the `hosts` of a network. If it
   is none of them, the reading stops here: not a network.
5. The fragment, from the first `#`, is ignored.
6. The path is split at `/`. One `/` at the end is ignored. An empty
   segment, `.`, `..` or a percent sign anywhere in the path makes a bad
   address.
7. The query is split at `&`, and each parameter at its first `=`. A
   parameter that the shape does not name is ignored. One that it names must
   be there exactly once, and its value must match as it is written, without
   decoding. When a shape has a `query`, a percent sign in the name of any
   parameter gives no match, and in a refused shape it refuses: it could be
   the same name in disguise.

## The answer

| `result` | Meaning | With |
|---|---|---|
| `target` | The address leads to a target. | `target` |
| `refused` | A known address shape that cannot be a target. | `network`, `reason` |
| `no_match` | A host of the network, and nothing its definition describes. | `network` |
| `not_a_network` | A well-formed address on a host of no definition. | |
| `bad_address` | Not an https address, or one that could deceive. | |

An app that offers votes on whole sites offers none after `refused`,
`no_match` or `bad_address`: `x.com/home` is not a vote on `x.com`.

A target has these fields:

| Field | Content |
|---|---|
| `network` | The id of the definition. |
| `number` | The number of the network in a vote, or null. |
| `kind` | The kind of the entry that matched. |
| `profile` | The profile, as the chain carries it. |
| `post` | The number the vote carries, whatever the codec, or null. In TypeScript it is a decimal text, because a JavaScript number is not exact above 2^53. |
| `claimed` | What the address only claims, in the order `profile`, `post`. |

An answer does not depend on the `status` of the network. **An app offers a
new vote only when the status is `active`** (`reserved`: on test networks
only).

## The address of a target

`permalink` holds one address per kind: `https://`, a host of the network,
and a template of the rest, whose fixed text may also hold `/ ? = &`. It
names every part of the target, and no other.

Apps show this address before a vote and open this one, not the address
that was pasted. A resolver rebuilds the parts from the profile and the post
and gives the address only if it leads back to the same target.

## Links in a text

Phones share a link with words around it. A text gives a target when it holds
**one link**, or several that can all be read and all give the same target, as
when a title repeats the link. Otherwise the app cannot know which one is meant:
`several_targets`, and the user pastes the one.

**A program may be stricter than these rules, never different.** It may give no target
where they give one, for example because it lets fewer characters end a link. It never
gives another target, and never one where they give none.

- A text has at most 16384 characters, counted in units of UTF-16 (most emoji are
  two); beyond, the answer is `no_link`.
- A word ends at white space, a quote `"`, a back-tick or an angle bracket. White
  space is U+0009 to U+000D, U+0020, U+00A0, U+1680, U+2000 to U+200A, U+2028,
  U+2029, U+202F, U+205F and U+3000.
- A word is a link when it holds `://`, with any scheme, or when it holds a
  host of a loaded network followed by `/` (a link without its `https://`). That
  host is the run of letters, digits, `.` and `-` in front of the `/`, without a
  `.` or `-` at its start and without all that ends in two of them:
  `...x.com/` and `-x.com/` hold `x.com`, `not-x.com/` does not.
- The link starts at the `https://` in front of the first `://`, at the start of
  the word or after one of `( [ { ' * , ; : ! |`, a character that is not ASCII,
  or marks of emphasis (`_`, `~`). Any other link cannot be read.
- **A word with a second link in it cannot be read**, whatever stands between the
  two: a second `://`, or a host of a loaded network followed by `/`, in front of
  the link or anywhere after its own host, also in its query or fragment and
  also right behind another letter.
- No way of writing hides a link. For these rules, a percent sign and two digits
  are the character they stand for, also as `%252F`, and one of 80 to FF is a
  character that belongs to no host; then a visible ASCII
  character written by its number as in the source of a page (`&#47;`, `&#047;`,
  `&#x2F;`, with or without the `;`) is that character, and so are `&sol;`, `&bsol;`,
  `&colon;` and `&period;`, each also with `&amp;` for its `&`.
  Then `\` is `/`, and a dot, a port or both in front of a `/` are left out: what
  holds `://` now holds a link, also `foo:/./bar`. Last, a colon in front of a `/` is
  left out too, with a dot in front of it. So `x.com./`, `x.com:443/` and `x.com:/`
  hold `x.com`.
- The link is read as it is, and again without each closing character at its end:
  `. , ; : ! ? ) ] } ' * |`, and `_` or `~` when the same mark opens an emphasis
  before the link (`-_see https://…_`): no ASCII letter or digit stands before that
  mark, and something other than the end of a word behind it. All readings that
  give an answer must give the same one, or the answer is `several_targets`; when
  all of them are refused, the reason is that of the longest.
- A closing character further in may have ended the link too, when the next
  character behind it that is not a closing one is neither a letter nor a digit
  (`_see https://…_/`). When the reading that ends there gives another target or
  a reason for none, the answer is `several_targets`.
- **An address is ASCII, so the first other character behind the host may end the
  link.** What ends there must give a target when it is read as above (when its readings
  disagree, the answer is `several_targets`), and behind it, to the end of the word, there
  may stand **only** this:
  - at most 64 marks, each a closing character of the first group above
    (`. , ; : ! ? ) ] } ' * |`) or one of the list at the
    [end of this section](#characters-behind-a-link): `。 、 ， ！ ？ ； 「 」 （ ） “ ” ‘ ’ « »`
    and others like them;
  - or, right behind the number of a post, kana, Han and Hangul, which are written
    without spaces, and the same marks among them: `…/status/42を見て。`. The number is
    made of digits only, the link ends in it, a digit more would make another number, and
    a letter `A-Z a-z` more would give neither a target nor a reason. The first of
    these letters is no numeral, and does not look like a digit, a dash, a slash or a
    box: the list at the end of this section names them.

  **Whatever else stands there, and whatever it means, the link cannot be read:** a letter,
  a digit or a sign of an address (`x.com/alice。bob`, `…/42？comment=7`), the same in
  another width or script (`…/42→４３`), an emoji, an arrow, a dash, `…`, a space nobody
  sees with a word behind it. A name is never followed by letters: `x.com/aliceさん` may
  be another name.

  Characters that nobody sees do not count: U+200B to U+200F, U+2060, U+2066 to U+2069
  and U+FEFF. But a letter must stand right behind the number, without one between.
  Two in a row of `. 。 ｡ , 、 ､ ，` among what stands there, the last character of the
  link included, say that the link was cut short, and it cannot be read.
- `[address](address)`, the same text twice, is one link; the first address ends at the
  first `](`. Behind the last bracket, too, only marks may stand, as above: shown as
  Markdown, anything else goes on with the address (`[x.com/alic](x.com/alic)e`, each with
  its `https://`). When the two differ in anything, they are two links, and a second link
  inside the address is one as in any other word: `several_targets`.
- A link with `..` among the closing characters at its end was cut short, and one
  with more than 64 of them is not read.
- A link that cannot be read gives `bad_address` when it is the only one, and
  `several_targets` when there are others. More than 32 links give
  `several_targets`.

Some ordinary texts hold one link and still give no target; the user then pastes the
link alone. Known ones: a letter behind a closing character of the link (`…/42's
replies`, `<…/42|Alice>`, `[url]…/42[/url]`, `7,…/42,alice`), a link cut short (`…/42...`,
`…/42…`), a link inside the query of another one, a query that holds a name ending in a
known host (`?ref=about.me/alice` holds `t.me/`), a link without `https://`, and one with
`http://`. So do words without a space behind a name (`x.com/aliceさん`) or behind a mark
(`x.com/alice。See`), an emoji or a dash without a space (`…/42👍`, `…/42—great`), and a
digit, a Latin letter or a sign among the words behind a number (`…/42の2枚目`,
`…/42を見て#tag`).

Known limit: beside a link that can be read, another one whose host is written with
characters that are not ASCII (`x。com/alice`, `ｘ.com/alice`) or with one that nobody sees
is not found when it stands in a word of its own. The answer is then the link that can be read.

[texts.json](../conformance/texts.json) holds texts and their answers for every program
that reads texts. An answer is `network:profile`, `network:profile/post`,
`refused:reason` or another result. Where it is a target, a program gives this one or none;
where it is not, a program gives no target.

### Characters behind a link

Code points, from and to. This is all that is allowed besides the closing characters.

- Marks: AB, BB, 2018-201F, 2039-203A, 203C, 2047-2049, 3001-3002, 3008-3011,
  3014-301B, 301D-301F, FF01, FF08-FF09, FF0C, FF1B, FF1F, FF3B, FF3D, FF5B, FF5D,
  FF5F-FF64.
- Letters, behind the number of a post only: 3041-3096, 30A1-30FA, 30FC, 4E00-9FFF,
  AC00-D7A3.
- Of these, not right behind the number: `一 二 三 四 五 六 七 八 九 十 百 千 万 萬 亿 億 兆 零 两 兩 廿 卅 卌 丗 幺 弌 弍 弎`,
  `壱 壹 弐 贰 貳 貮 参 叁 參 叄 肆 伍 陸 陆 漆 柒 捌 玖 拾 佰 仟 阡 陌`,
  `丨 丿 口 工 卜 ノ ニ ロ エ ー`.
- Seen by nobody: 200B-200F, 2060, 2066-2069, FEFF.

## Votes read from the chain

A vote on the chain has a number, a profile and maybe a post, and no
address. The kind is the one whose form it fits; when it fits none,
there is no target. Whoever wrote the vote may have used a link with a false
name, so its target claims everything that any address of its kind may claim.

## Test cases

`networks/<id>/vectors.json` holds the test cases
([vectors.schema.json](vectors.schema.json)).

| Group | Content | Needed |
|---|---|---|
| `target` | Addresses that give a target: the kind, the profile, the post (the number the vote carries, in decimal), what is `claimed`, and the permalink | always |
| `same` | For one address of `target`, variants that give the same target: the mobile host, tracking parameters, upper case, a slash at the end | always |
| `none` | Addresses that give no target. When a `refuse` entry matches, the case states the `reason` | always |
| `forgery` | Addresses made to deceive: look-alike hosts, a user part (`https://x.com@other.example/…`), another host with the address in its path, `http:`, ports, encoded slashes and dots, back-slashes, letters of another script | always |
| `short_link` | Short links people share for this network: no target | always |
| `page_id` | An address, the page (its `address` and the `attributes` of one element) and the target, or `null` when there must be none: a page of another site, another profile, attributes that do not agree, a value that is not a number. `{ "base64url": "…" }` stands for the base64url of a text | when an entry has a `page_id` |
| `not_the_same` | Pairs of addresses that must give different targets | with more than one kind |
| `claimed` | `pairs`: one item under two names, which are two targets. `entries`: for every entry of `targets`, an address and what it claims | when an entry claims something |
| `chain` | An address, a direction and the exact script of the vote, in hex | when the network has a number |
| `old` | Scripts that votes on the chain already use, and what they mean | when the status is `active` or `frozen` |
| `breaking` | Cases changed on purpose, see below | |

The checks also ask for these cases, because no rule can tell what a site does:

- every entry of `targets` and of `refuse` is met by a case; an entry with a
  `page_id`, by one that gives a target and one that does not. For each `page_id`
  case with a target, the checks also try the link without the page, without each
  attribute and on pages of other sites, and expect `needs_lookup`;
- when a kind has several entries, or an entry several hosts, the groups of `same`
  show each entry on each of its hosts next to the others: that they open one item
  is a fact about the site. An entry with `more` has a longer address there, and a
  part that is not in the target two values;
- each word of a `not` has a case in `none` that would give a target without it;
- `none` holds addresses of the network, well written; those made to deceive are
  in `forgery`, which has at least a host of the network inside a host of
  another site, an address with a user part, and one that starts with `http:`;
- an address in `short_link` starts with `https://`.

## Changes

Votes are compared byte by byte and can never be merged. Once a network is
`active`, an address that gave a target must give the same target after any
change, and an address that gave none must not start to give one unnoticed.
The checks do two things:

- they ask the definition from before the change and the new one every address of
  the cases, those from before and the new ones, with the page of each `page_id`
  case, and expect the same target, or none, from both;
- they compare the cases of `target`, `same`, `page_id`, `chain` and `old` with
  those before: none may change or disappear.

A difference is refused unless the change adds an entry to `breaking` that names
the case: its `group`, the `case` (its address or script), for a case of `page_id`
its `page`, and `why`. An entry explains the change that adds it and no later one,
so it is removed with the next change; one that explains nothing is refused too.
A new case whose address gave no target before, and gives one now, needs no entry:
the checks name it in a note for the reviewers. Another `reason` for no target is
not a difference. Two maintainers review such a
change.

When a rule of this text becomes stricter, the definition from before may not load
any more. Then the new one is compared with what the cases from before say.

The register follows the same idea: a number keeps its network, and a network
never goes back to an earlier state.

A network that is `proposed` or `reserved` may still change freely.

## Definitions kept elsewhere

An app can take a definition that is not in this repository, for example with
a module of its own. The same rules and test cases apply. In addition, such a
definition:

- takes nothing of a network in the register, with or without a definition: not
  its id, its RANK name, its name or what the register says it is, nor one of its
  hosts as a name: `T.me` is refused. Names are compared
  [as a reader sees them](#names-that-read-alike);
- has names in ASCII, at most 32 characters: words with one space between them, of
  letters, digits and `- _ . ' &`, with `(` in front of a word and `) , :` behind it;
- has at most 8 hosts, none of them **on the site** of a network defined here:
  not its host, nor one under it, above it or beside it. Two hosts are on one
  site when their last two names are the same. Under a suffix such as `co.uk`
  that counts strangers as one site, and the second one is refused.
  [hosts.json](../conformance/hosts.json) holds examples that every program
  must answer the same way;
- has no number, or a number for tests (0xf0 to 0xff), and is `proposed` or
  `reserved`. A real number is given by the register only, to a network of this
  repository.

**In a definition from outside, every post, message and video is "as written in
the link", and so is a profile or a channel made of several parts; the author link
of the page can contradict that, and never confirms it.** Here, somebody tried on
the site what `claimed` and `bound` say; there, they are the word of the author of the
definition, who also chose which link of the page is the author's. So an app
[says so before the vote](#what-an-app-does-with-a-claimed-target), and offers no
vote when that link names another profile. (An item without a `post`, such as
`v:{video}`, names no author: there is nothing to contradict.) The resolver gives
the same target and the same `claimed` in both cases. What changes is the app's
answer to "is the author checked?" (in TypeScript, `asWritten`).

[outside.json](../conformance/outside.json) holds the cases.

A loader takes such definitions apart from those of this repository, and marks
their networks (in TypeScript, the second list of `loadDefinitions` and
`outside`). One that breaks a rule is left out, and it never makes a definition
of this repository fail: not by its id, its number, its RANK name or a host. A
loader does not know the register: this command also compares the names with it.

```sh
node tools/check.ts <folder with network.json and vectors.json>
```

### Names that read alike

A known name is a **brand** or an **ordinary word**. Every network with a definition here
is a brand; for the others, `name_is` in [register.json](../register.json) says it.

1. Only letters and digits count, without case. Those that look alike are one: `1 i l`,
   `0 o`, `3 e`, `4 a`, `5 s`, `7 t`, `8 b`, `6 9 g q`, `2 z`.
2. In the known name, `rn` is then `m`, `vv` is `w` and `cl` is `d`. In the new name, each of
   these letters may be written as its pair: `Telegrarn` reads as `Telegram`. The
   pairs of the new name are not replaced: `twitternews` holds `twitter`.
3. A word starts behind a space or a sign, at a capital behind a small letter, at the
   last capital of several when a small letter follows it (`XML|Feed`), and between a letter
   and a digit.
4. A **brand of 5 letters or more**, counted after step 2, is not allowed anywhere in the
   new name: not in `TelegramOfficial`, not in `You Tube`. When it runs over a space or a sign,
   it counts only from the start of a word: `Pilot USA` does not hold `Lotus`.
5. A **shorter brand**, such as `X`, is not allowed as a whole word, or as several joined:
   `DemoX` and `X2` are refused, `Xing` is not.
6. An **ordinary word**, such as `poker`, is not allowed as the whole name. `PokerStars`
   is another name.

Known limits: a brand that starts inside a word and runs over a sign is not seen
(`mytele-gram`), nor one with another letter that is not on the list of look-alikes
(`Tellegram`, `Twitler`). Such a name is allowed: these rules alone do not show that a name
is honest.

An app can compare with more names in the same way: those of its own products and
of the other definitions it has. [names.json](../conformance/names.json) holds examples
that every program must answer the same way.
