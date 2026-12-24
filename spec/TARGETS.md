# RANK targets, for authors of definitions

A RANK vote burns coins for or against something. What it is on is its
**target**. This page says what a target is made of and how to choose the
ids of a new network. The format of a definition is in
[DEFINITION.md](DEFINITION.md).

## What a vote says

A plain vote is one output of a transaction. Its script is a list of short
pieces, each written as its length and its bytes:

| Piece | Bytes |
|---|---|
| `OP_RETURN` | `6a` |
| the word `RANK` | `04 52414e4b` |
| for (`OP_1`) or against (`OP_0`) | `51` or `00` |
| the number of the network | `01` and one byte |
| the profile | its length and its bytes |
| the post, if any | `08` and 8 bytes, the most significant first |

The coins of that output are burned, and they are the weight of the vote.

A vote for post 42 of `alice` on X, network number 1:

```
6a 04 52414e4b 51 01 01 05 616c696365 08 000000000000002a
```

Reading is a little wider than writing:

- **Zero bytes in a profile are left out.** Many votes on X fill the handle
  with zero bytes to 16 bytes. They name the same profile. The resolvers
  write the profile without them.
- **One more piece may follow**, of 1 to 48 bytes: a display name. It is a
  label and never a part of the target. When there is no post and the piece
  has exactly 8 bytes, it is read as a post.

## Profile and post

- The **profile** is required: 1 to 64 characters. A definition makes it of
  letters, digits and `- . _ ~ @ : + /`.
- The **post** is optional: a number from 1 to 2^64-1.

A vote on a post counts for the post and also for its profile. So the
profile must be right, not only the post: see
[claimed parts](DEFINITION.md#claimed-parts).

Nodes compare targets byte by byte and correct nothing. `Alice` and `alice`
would be two profiles with two scores, for good. This is why a definition
gives one spelling, and why the choice of the ids matters more than
anything else in it.

## Choosing the ids

1. **Permanent rather than readable.** Take the id that never changes hands.
   Names are renamed, released and sold. When the address carries only a
   name that can change hands, refuse it with `needs_lookup`. (X profiles
   are the exception: they are named by handle, because the votes on the
   chain already are.)
2. **One spelling.** Fold the case when the network ignores it. Keep it when
   the network does not.
3. **From the address**, never from a text on the page and never from a
   request to the site. When only the page has the permanent id, it can come
   from an attribute of the page, under strict conditions:
   [`page_id`](DEFINITION.md#an-id-that-only-the-page-has).
4. **At most 64 characters.**
5. **Bytes of its own for each kind.** The chain has the profile and the number
   of a vote, and not its kind. If posts and comments had the same profile, a
   vote on comment 42 would be a vote on post 42. Start one of the profiles
   with a fixed text that the other can never start with, such as
   `c:{group}`, or take one of the kinds only.

## Telegram channels

Existing votes name a Telegram chat by its numeric chat id. For a channel, that
is `-100` followed by the number of the channel, `-1001234567890` for the number
`1234567890`. Written this way it is the chat id for numbers of ten digits only,
so the definition takes no others.

A channel's public page has the number too, in the attribute `data-view` of a
message, under the name `c`. **There it is minus the bare number, not the chat
id.** For the channel number `1001234567` the page says `-1001234567`, which
looks like a chat id because the number itself starts with 100. The profile of
the vote is `-1001001234567`. The form of the attribute was looked up on the page of
one public channel; that the profile equals the chat id follows from the rule
above.

## When the address has no author

A video address often names the video and not its channel. Put the item in
the profile place, with a fixed text in front that no profile of the network
can start with: `v:Example-idQ`. A vote on it does not count for the
channel. It works from the link alone, the same way in every app.

## Packing an item id into 8 bytes

A post has exactly 8 bytes. The `codec` of a part says how an id fits:

| Id of the network | Codec |
|---|---|
| a decimal number | `u64` |
| a number in base 36, such as `1abc2d` | `base36-u64` |
| 11 characters of base64url for 8 bytes, such as `Example-idQ` | `base64url8` |
| a 13-character record key that sorts by time | `tid-u64` |

An id that is longer than 8 bytes does not fit a post. It can still go in
the profile place, when it fits in 64 characters with its fixed text.

Two ids can look alike and be packed differently: 11 characters of nearly
the same alphabet are 8 bytes on one network and a number written digit by
digit on another. Test your definition with ids that you know. If yours
needs another codec, say so in the issue: codecs are written once, in the
resolvers.

## Trying a script

In a copy of this repository, this reads a script and sends nothing:

```sh
node --input-type=module -e "
import { fromHex, readVote } from './resolver-ts/src/index.ts';
console.log(readVote(fromHex('6a0452414e4b51010105616c696365')));"
```

It prints the direction, the number of the network, the profile and the post.
A Lotus node gives its own reading of a script at `/api/v1/social/decode`.
