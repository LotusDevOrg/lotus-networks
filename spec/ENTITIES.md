# Votes on a website or a Wikidata item

A vote can also be on something that is no post and no profile: a website, or
anything with an item in Wikidata. In RANK this is the network `entity`, number 6. It has
no folder in `networks/`, and nobody has to add one: these rules are the same for
every site.

The thing voted on has a **key**, such as `wd:Q243` or `dns:example.com`. The profile of the
vote is the **id** of the key: 26 letters, made from the key alone. The full rules, with the
lists of names and what can be registered, are in the
[documentation of Lotus](https://lotusia.network/docs/entity/). This page says what the
functions of this repository do. [vectors.json](../entities/vectors.json) holds the
cases that every program must answer the same way.

## From an address to a key

`entityKey` takes the loaded definitions and an address. It reads the address with their
[strict reader](DEFINITION.md#reading-an-address): `https://` only, no user, no port, ASCII
only, nothing repaired. The first row that fits is the answer.

| Address | Key |
|---|---|
| on a host of a loaded network, or under one, both without a `www.` in front | none |
| on `www.wikidata.org`, `m.wikidata.org` or `wikidata.org`, with the path `/wiki/Q…`, `/wiki/Special:EntityPage/Q…` or `/entity/Q…` | `wd:Q…`: a number without a zero in front, of at most 19 digits |
| any other one on these hosts | none |
| on another host | `dns:` and the host, in lower case, without one `www.` in front |

- The query of an address of Wikidata can have `uselang` only. `curid`, `oldid`, `title`
  and others show another page than the path says.
- `www.` stays when nothing but one name would be left: `www.example`.
- A host has two names or more, and the last one starts with a letter. An IP address has
  no key, in any way of writing it.
- The path of another host is not read: `https://example.com/any/page` is the site
  `example.com`, and the answer says that the address is one **page** of it: something
  follows the host, other than a single `/` and an empty `?` or `#`. A site under
  another one is another site: `blog.example.com`.
- The first row also holds for a name that the network does not list.
  `https://m.x.com/…` shows a post, and `resolve` does not know the host: a vote on the
  site `x.com` would be a vote on something else than what the user sees.

## The key and its id

`checkKey` says whether a text is a key. The first of these that is wrong is the answer:

| Answer | When |
|---|---|
| `too_long` | More than 200 bytes in UTF-8. |
| `syntax` | A character that is not printable ASCII, or a space. |
| `scheme` | No `:`, or something else than `wd`, `dns`, `fr-siren`, `fr-siret` or `coll` in front of the first one. |
| `syntax` | What follows is not written as the scheme wants it. |
| `check_digit` | A French company number (`fr-siren`, 9 digits) or establishment number (`fr-siret`, 14 digits) with a wrong check digit. |

| Scheme | What follows |
|---|---|
| `wd` | `Q` and a number from 1, at most 19 digits. |
| `dns` | A host in lower case: two names or more with single dots between them, at most 63 characters each, the last one not only digits. |
| `fr-siren`, `fr-siret` | The digits. The check is the one of Luhn. The establishments of La Poste, `356000000…`, have a sum of digits that is a multiple of 5 instead. |
| `coll` | The id of the owner, `:`, and at most 64 small letters, digits and single dashes between them. |

`entityId` gives the id: the first 16 bytes of the SHA-256 of `lotus-entity-v1`, a zero byte and
the key, in base 32 with the letters `a-z2-7` and no padding. `entityTarget` gives the target of
a vote. It has nothing [claimed](DEFINITION.md#claimed-parts): the page the user is on is
the thing voted on.

## What an app does

1. It asks `resolve` first. When a network has the host, its answer stands, also when it is
   that the address is no target. **An app never falls back to the site**: a vote on `x.com`
   is not a vote on a post that could not be read. `entityKey` gives no key there.
2. When the address is one page of a site, the app says so and asks: "This is one page of
   example.com. A vote counts for the whole site." The page may be a post or a profile on
   a site that has no definition here.
3. It shows the key next to the vote button, and the name of the thing only when it comes
   from Wikidata itself. A page can say anything about what it is.
4. For an article of Wikipedia it takes the item [from the frame of the
   page](#an-article-of-wikipedia), or none.
5. For an item it finds out [whether it was merged](#merged-items) into another one.
6. Whoever makes the vote checks the key again with `checkKey`, and makes the id itself.
   Neither comes from a page or a module.

### An article of Wikipedia

A page is one of Wikipedia only when its address starts with `https://` and its whole host
is `<language>.wikipedia.org` or, for phones, `<language>.m.wikipedia.org`. The language is
one name of small letters, digits and dashes that starts with a letter, such as `en` or
`zh-yue`. **A host that only contains such a name is another site**: a page on
`en.wikipedia.org.example.com` can look the same, and would choose what is voted on. On any
other host an app reads no link of the page.

By its address, an article is one page of the site `en.wikipedia.org`. The page also
links to its item in Wikidata, and an app that has the page open can read that link. Many
links on it lead to Wikidata. Only these two count, which the site itself puts around
the article:

- the links inside the element with the id `t-wikibase` ("Wikidata item", among the tools);
- the links with the class `wbc-editpage` ("Edit links", at the languages).

**None of them counts inside the article**, that is inside an element with the id
`mw-content-text` or `bodyContent`, or the class `mw-parser-output`: whoever edits the article
can put any link there, with this id or class too.

The app gives the full address of each link that counts to `entityKey`. When all of them
give the same `wd:` key, that is the item. When there is no such link, when one gives no
`wd:` key, or when two give different ones, there is no vote on an item.

### Merged items

Two items of Wikidata can be merged. The address of the old one then shows the other:
`https://www.wikidata.org/wiki/Q19746657` shows Q1000. The key of the address is still
`wd:Q19746657`, because the functions here ask nobody, and a vote on it does not count for
what the user sees.

So the app finds out before the vote which item it is today. Any of these tells it:

- the page of the item, when it is open: the address in its `<link rel="canonical">`;
- `https://www.wikidata.org/wiki/Special:EntityData/Q19746657.json`: the number of the one
  entry in `entities`;
- a copy of the data of Wikidata.

If the number is another one, the app makes the key of that one and shows it, or offers
no vote. **It never votes for the old number without a word.** When it cannot find
out, it says so next to the key.
