<!-- Written by "npm run register" from register.json. Change that file, not this one. -->

# Register of RANK numbers

A RANK vote names its network by one number, 0 to 255. This is the one list
that says which number is which network.

| Number | Decimal | RANK name | What it is | State | Definition |
|---|---|---|---|---|---|
| 0x00 | 0 | `lotus` | Lotus address | active |  |
| 0x01 | 1 | `twitter` | X | active | [twitter](networks/twitter/network.json) |
| 0x02 | 2 | `nostr` | Nostr | active |  |
| 0x03 | 3 | `telegram` | Telegram | active | [telegram](networks/telegram/network.json) |
| 0x04 | 4 | `poker` | Poker players and events | active |  |
| 0x05 | 5 | `localbusiness` | Local businesses, by registration number | active |  |
| 0x06 | 6 | `entity` | Things named by a canonical key | active |  |
| 0x07 | 7 | `lotus` | Lotus address, a second number of 0x00 | active |  |
| 0x08 | 8 | `facebook` | Facebook | reserved |  |
| 0x09 | 9 | `fr-president-2027` | Candidates of the French presidential election of 2027, by Wikidata id | active |  |
| 0x0a | 10 | `youtube` | YouTube | reserved | [youtube](networks/youtube/network.json) |

The next free number is 0x0b.

[register.json](register.json) holds the same list as data, with the hosts of
each network.

## Ranges

| Numbers | Use |
|---|---|
| 0x00 to 0x09 | Assigned before this register, or reserved, as the list says. The meaning of an assigned number never changes. |
| 0x0a to 0xef | Assigned in order, one per network. A network made of many servers takes one number, not one per server. |
| 0xf0 to 0xff | For tests only. Never in a released app. |

## States

| State | Meaning |
|---|---|
| proposed | A definition under review. It has no number, or one that is only held for it. |
| reserved | The number is held. Votes on test networks only. |
| active | A Lotus release shows its votes. Apps may write them. |
| frozen | Votes already written stay readable; apps offer no new ones. |

A network moves down this table, never up.

Only the maintainers make a network `active`, and only when all of this is true:

- the network has a number, given in this register;
- a Lotus node release that shows the votes of the network is out, or ships
  with this change; `rank.named_from` in the definition names that release;
- the definition and its test cases have been reviewed by two maintainers.

Before that, a vote would be paid for and shown by no node. An app that copies a
definition copies its status too, and never sets `active` by itself.

Maintainers assign a number when they accept a definition. A number is never
given to another network, even when its network is frozen.

## Vote directions

A vote is **for** (`OP_1`) or **against** (`OP_0`). `OP_16` marks an entry
that names a post without voting. `OP_2` to `OP_15` are reserved: no app may
write them.
