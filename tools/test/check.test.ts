import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkTree } from '../lib/check-tree.ts';
import { typescript, type Engine } from '../lib/engine.ts';
import type { Tree } from '../lib/tree.ts';
import { changed, tree as clean } from './tree.ts';

const X = 'networks/twitter/network.json', XV = 'networks/twitter/vectors.json', T = 'networks/telegram/network.json', TV = 'networks/telegram/vectors.json', Y = 'networks/youtube/network.json', YV = 'networks/youtube/vectors.json';
async function finds(tree: Tree, ...expected: RegExp[]): Promise<void> {
    const { problems } = await checkTree(tree);
    for (const e of expected) assert.ok(problems.some((p) => e.test(p)), `no problem like ${e} in:\n${problems.join('\n') || '(none)'}`);
}

test('the tree without a change has no problem', async () => {
    const { problems, cases } = await checkTree(clean);
    assert.deepEqual(problems, []);
    assert.ok(cases > 300, String(cases));
});

test('files: broken JSON, a key twice, a wrong folder, a file too many or missing', async () => {
    await finds(changed([X, '"spec": 1,', '"spec": 1']), /networks\/twitter\/network\.json: not JSON/);
    await finds(changed([X, '"hosts":', '"hosts": ["other.example"], "hosts":']), /networks\/twitter\/network\.json: "hosts" stands twice in an object, at hosts$/);
    // At every level, also with an escape, and in the test cases: the place is named.
    await finds(changed([X, '"chars": "A-Za-z0-9_",', '"chars": "a-z", "ch\\u0061rs": "A-Za-z0-9_",']), /^networks\/twitter\/network\.json: "chars" stands twice in an object, at vars\.handle\.chars$/);
    await finds(changed([X, '"claimed": [] }', '"claimed": [], "claimed": ["profile"] }']), /^networks\/twitter\/network\.json: "claimed" stands twice in an object, at targets\.1\.claimed$/);
    await finds(changed([XV, '"kind": "profile",', '"kind": "post", "kind": "profile",']), /^networks\/twitter\/vectors\.json: "kind" stands twice in an object, at target\.1\.kind$/);
    await finds(changed([X, '"id": "twitter"', '"id": "x"']), /networks\/twitter\/network\.json: id must be "twitter"/);
    await finds(changed([XV, '"network": "twitter"', '"network": "x"']), /networks\/twitter\/vectors\.json: network must be "twitter"/);
    const files = new Map(clean.files);
    files.set('networks/twitter/notes.txt', 'x');
    files.delete(YV);
    await finds({ files }, /networks\/twitter\/notes\.txt: unexpected file/, /networks\/youtube: vectors\.json is missing/);
});

test('files: a file that cannot be read is told once, also when its test cases are missing', async () => {
    for (const [from, to, says] of [['"spec": 1,', '"spec": 1', 'not JSON: '], ['"spec": 1,', '"spec": 1, "spec": 1,', '"spec" stands twice in an object, at spec']] as const) {
        const files = new Map(changed([X, from, to]).files);
        const told = async (): Promise<string[]> => (await checkTree({ files })).problems.filter((p) => p.startsWith(`${X}: `));
        const both = await told();
        assert.ok(both.length === 1 && both[0]?.startsWith(`${X}: ${says}`), both.join('\n'));
        files.delete(XV);
        assert.deepEqual(await told(), both);
    }
});

test('definitions: the schema and the resolver both refuse an unknown field', async () => {
    await finds(changed([X, '"spec": 1,', '"spec": 1, "note": "x",']), /network\.json: schema: .*note/, /network\.json: note: unknown field/);
});

test('definitions: a host of another network', async () => {
    await finds(changed([Y, '"youtu.be"]', '"youtu.be", "t.me"]']), /youtube\/network\.json: another definition also claims the host t\.me/, /telegram\/network\.json: another definition also claims the host t\.me/);
});

test('test cases: every group that is needed is there', async () => {
    for (const group of ['target', 'same', 'none', 'forgery', 'short_link']) await finds(changed([XV, `"${group}": [`, `"why_${group}": [`]), new RegExp(`vectors\\.json: schema: .*${group}`));
    await finds(changed([XV, /"claimed": \{\n[\s\S]*?\n {2}\},\n/, '']), /the group "claimed" is missing/);
    await finds(changed([XV, /"chain": \[[\s\S]*?\n {2}\],\n/, '']), /the group "chain" is missing/);
    await finds(changed([XV, /"not_the_same": \[[\s\S]*?\n {2}\],\n/, '']), /the group "not_the_same" is missing/);
    await finds(changed([XV, /,\n {2}"old": \[[\s\S]*?\n {2}\]\n/, '\n']), /the group "old" is missing/);
});

test('test cases: a wrong expectation is found in every group', async () => {
    await finds(changed([XV, '"profile": "a",', '"profile": "b",']), /target https:\/\/x\.com\/a: /);
    await finds(changed([XV, '"claimed": ["profile"], "permalink"', '"claimed": [], "permalink"']), /target https:\/\/x\.com\/alice\/status\/1234567890123456789: .*claimed/);
    await finds(changed([XV, '"permalink": "https://x.com/a"', '"permalink": "https://x.com/b"']), /permalink of https:\/\/x\.com\/a: /);
    await finds(changed([XV, '"https://x.com/Alice",', '"https://x.com/Bob",']), /same https:\/\/x\.com\/Bob: /);
    await finds(changed([XV, '{ "address": "https://x.com/home" }', '{ "address": "https://x.com/bob" }']), /none https:\/\/x\.com\/bob: /);
    await finds(changed([XV, '{ "address": "https://x.com/home" }', '{ "address": "https://x.com/home", "reason": "no_author" }']), /none https:\/\/x\.com\/home: /);
    await finds(changed([XV, '"http://x.com/alice/status', '"https://x.com/alice/status']), /forgery https:\/\/x\.com\/alice\/status/);
    await finds(changed([XV, '"https://bit.ly/AbCdEf"', '"https://x.com/AbCdEf"']), /short_link https:\/\/x\.com\/AbCdEf/);
    await finds(changed([XV, '["https://x.com/alice", "https://x.com/bob"]', '["https://x.com/alice", "https://x.com/ALICE"]']), /not_the_same https:\/\/x\.com\/alice/);
    await finds(changed([XV, '["https://x.com/alice", "https://x.com/bob"]', '["https://x.com/alice", "https://x.com/home"]']), /not_the_same https:\/\/x\.com\/home: /);
    await finds(changed([XV, '51010105616c696365"', '51010105616c696366"']), /chain for https:\/\/x\.com\/alice: /);
    await finds(changed([TV, '"kind": null, "profile": "123456789"', '"kind": null, "profile": "123456780"']), /old 6a0452414e4b51010309313233343536373839: /);
    await finds(changed([TV, '"kind": null, "profile": "123456789"', '"kind": "message", "profile": "123456789"']), /old 6a0452414e4b51010309313233343536373839: /);
});

test('test cases: a "same" case starts from a target case', async () => {
    await finds(changed([XV, '"address": "https://x.com/alice",\n      "claimed": []', '"address": "https://x.com/Alice",\n      "claimed": []']), /same https:\/\/x\.com\/Alice: .*target/);
});

test('claimed: pairs name one item under two names, entries cover every entry', async () => {
    const pair = '["https://twitter.com/alice/status/42/photo/1", "https://x.com/bob/status/42"]';
    await finds(changed([XV, pair, '["https://x.com/alice/status/42", "https://x.com/bob/status/43"]']), /claimed .*status\/42.*differ only/);
    await finds(changed([XV, pair, '["https://x.com/alice", "https://x.com/bob"]']), /claimed .*nothing is claimed/);
    await finds(changed([XV, pair, '["https://x.com/alice/status/42", "https://x.com/Alice/status/42"]']), /claimed .*same target/);
    await finds(changed([XV, /,\n {6}\{ "entry": 1[^\n]*/, '']), /claimed: no case for entry 1/);
    await finds(changed([XV, '{ "entry": 1, "address": "https://x.com/alice"', '{ "entry": 1, "address": "https://x.com/alice/status/42"']), /claimed: https:\/\/x\.com\/alice\/status\/42 is not read by entry 1/);
    await finds(changed([XV, '"address": "https://x.com/alice", "claimed": [] }\n    ]', '"address": "https://x.com/alice", "claimed": ["profile"] }\n    ]']), /claimed: entry 1 claims nothing/);
});

test('page_id: the group is needed, every entry has a good and a bad element, and a wrong case is found', async () => {
    const group = /"page_id": \[\n {4}\{\n {6}"address"[\s\S]*?\n {2}\],\n/;
    await finds(changed([TV, group, '']), /the group "page_id" is missing/);
    await finds(changed([TV, 'https://t.me/s/Example_Channel/4242?before=5000', 'https://t.me/Example_Channel/4242']), /page_id: no case with a target meets entry 2/);
    await finds(changed([TV, group, '"page_id": [{ "address": "https://t.me/example_channel/4242", "page": { "address": "https://t.me/s/example_channel", "attributes": { "data-post": "example_channel/4242", "data-view": { "base64url": "{\\"c\\":-1001234567,\\"p\\":4242}" } } }, "target": { "kind": "message", "profile": "-1001001234567", "post": "4242", "claimed": [], "permalink": "https://t.me/c/1001234567/4242" } }],\n']), /page_id: no case without a target/);
    // The mistake to fear most: the value of the page taken for the chat id.
    await finds(changed([TV, '"profile": "-1001001234567"', '"profile": "-1001234567"']), /page_id https:\/\/t\.me\/example_channel\/4242: expected .*-1001234567"/);
    await finds(changed([TV, '"permalink": "https://t.me/c/1001234567/4242"', '"permalink": "https://t.me/c/1234567890/4242"']), /permalink of https:\/\/t\.me\/example_channel\/4242: /);
    await finds(changed([TV, '"data-post": "other_channel/4242"', '"data-post": "example_channel/4242"']), /page_id https:\/\/t\.me\/example_channel\/4242: expected .*needs_lookup/);
    await finds(changed([TV, '"data-post": "other_channel/4242"', '"data-posts": "other_channel/4242"']), /page_id https:\/\/t\.me\/example_channel\/4242: the definition does not read data-posts/);
    await finds(changed([TV, '"address": "https://t.me/example_channel/4242",\n      "page": { "address": "https://t.me/s/example_channel", "attributes": { "data-post": "other', '"address": "https://t.me/c/1234567890/4242",\n      "page": { "address": "https://t.me/s/example_channel", "attributes": { "data-post": "other']), /page_id https:\/\/t\.me\/c\/1234567890\/4242: must be an address that needs the page/);
    await finds(changed([TV, '"address": "https://other.example/s/example_channel"', '"address": "https://t.me/s/other_channel"']), /page_id https:\/\/t\.me\/example_channel\/4242: expected .*needs_lookup/);
    await finds(changed([XV, '  "claimed": {', '  "page_id": [{ "address": "https://x.com/home", "page": { "attributes": {} }, "target": null }],\n  "claimed": {']), /twitter.*the group "page_id" is there, but no entry needs a page/);
});

test('page_id: a definition that does not compare what it should is found by the good cases alone', async () => {
    // Without this check any message would lend its number to any link of the channel's page.
    await finds(changed([T, '"attr": "data-post", "is": "{name}/{message}"', '"attr": "data-post", "is": "{name}"']), /page_id https/);
});

test('a host of short links gives no target by an entry that names no host', async () => {
    const short = ['"youtu.be"],\n', '"youtu.be", "yt.example"],\n'] as const;
    const refuse = ['"refuse": [', '"refuse": [\n    { "host": ["yt.example"], "path": ["{name}"], "reason": "short_link" },'] as const;
    const open = ['"host": ["www.youtube.com", "youtube.com", "m.youtube.com"], "path": ["watch"]', '"path": ["watch"]'] as const;
    await finds(changed([Y, ...short], [Y, ...refuse], [Y, ...open]), /youtube.*targets\.0: is also read on yt\.example, a host of short links: list its hosts in "host"/);
    const { problems } = await checkTree(changed([Y, ...short], [Y, ...refuse], [Y, ...open]));
    assert.equal(problems.filter((p) => /targets\.[123]: is also read/.test(p)).length, 0, 'the others name their hosts');
});

test('a post that is not written as its number says what it must be', async () => {
    await finds(changed([XV, '"post": "1234567890123456789"', '"post": "4t9xk"']), /vectors\.json: schema: target\.\d+\.post .*the number the vote carries, in decimal/);
});

test('every entry of targets and of refuse is met by a case', async () => {
    await finds(changed([Y, '{ "path": ["playlist"], "reason": "not_an_item" }', '{ "path": ["playlist"], "reason": "not_an_item" }, { "path": ["feed"], "reason": "not_an_item" }']), /refuse\.5: no case of "none" meets it/);
    await finds(changed([Y, '    { "kind": "channel", "host"', '    { "kind": "video", "path": ["live", "{video}"], "profile": "v:{video}", "claimed": [] },\n    { "kind": "channel", "host"']), /targets\.3: no case of "target" or "same" meets it/);
});

test('names: two networks cannot have one name', async () => {
    await finds(changed([Y, '"name": "YouTube"', '"name": "tele GRAM"']), /youtube\/network\.json: name "tele GRAM" is the name of telegram/);
});

test('register: numbers, names and states agree with the definitions', async () => {
    const R = 'register.json';
    await finds(changed([R, '"number": 10, "name": "youtube"', '"number": 11, "name": "youtube"']), /register\.json: 0x0a is skipped/, /youtube.*rank\.byte is 0x0a, the register says 0x0b/);
    await finds(changed([R, '"name": "youtube", "state"', '"name": "yt", "state"']), /youtube.*rank\.name/);
    await finds(changed([R, '"name": "youtube", "state": "reserved"', '"name": "youtube", "state": "active"']), /youtube.*status is proposed, the register says active/);
    await finds(changed([R, '"id": "youtube"', '"id": "tube"']), /youtube.*not in register\.json/);
    await finds(changed([R, '"id": "nostr", "number": 2, "name": "nostr", "state": "active", "about": "Nostr", "definition": false', '"id": "nostr", "number": 2, "name": "nostr", "state": "active", "about": "Nostr", "definition": true']), /register\.json: does not match the definitions/);
    await finds(changed([R, '"id": "nostr", "number": 2, "name": "nostr"', '"id": "nostr", "number": 2, "name": "poker"']), /register\.json: the name poker is there twice/);
    await finds(changed([R, '"number": 2,', '"number": 1,']), /register\.json: 0x01 .*order/);
    await finds(changed([R, '"number": 10, "name": "youtube", "state": "reserved"', '"number": null, "name": "youtube", "state": "reserved"']), /register\.json: youtube is reserved and has no number/);
    await finds(changed([R, '"spec": 1,', '"spec": 1, "x": 1,']), /register\.json: schema/);
    await finds(changed([R, '"t.me"', '"t.example"']), /register\.json: does not match the definitions; run "npm run register"/);
    await finds(changed(['REGISTER.md', 'YouTube', 'Youtube']), /REGISTER\.md: .*npm run register/);
});

test('a network is active only once a node release knows its name', async () => {
    const active = [['register.json', '"name": "youtube", "state": "reserved"', '"name": "youtube", "state": "active"'], [Y, '"status": "proposed"', '"status": "active"']] satisfies [string, string, string][];
    await finds(changed(...active), /youtube\/network\.json: status is active, but rank\.named_from is null: .*node release/);
    const { problems } = await checkTree(changed(...active, [Y, '"named_from": null', '"named_from": "12.9.0"']));
    assert.deepEqual(problems.filter((p) => p.includes('named_from')), []);
});

test('two networks with hosts on one site: a warning for the reviewers, not a problem', async () => {
    const { problems, warnings } = await checkTree(changed([T, '"hosts": ["t.me"]', '"hosts": ["t.me", "music.youtube.com"]']));
    assert.deepEqual(warnings.filter((w) => !w.includes('"more"')), ['networks/telegram/network.json: the host music.youtube.com is on the site of youtube']);
    assert.ok(!problems.some((p) => p.includes('on the site')), problems.join('\n'));
});

test('a part of the address that the target drops: the author shows that it changes nothing', async () => {
    // youtube: /shorts/<video> with a name in front, which the target does not hold
    const slug: [string, string, string] = [Y, '"path": ["shorts", "{video}"], "profile"', '"path": ["shorts", "{name}", "{video}"], "profile"'];
    const cases = (same: string): Tree => changed(slug, [YV, 'https://www.youtube.com/shorts/', 'https://www.youtube.com/shorts/one.name/'], [YV, '"variants": [', `"variants": [\n${same}`]);
    const dropped = /youtube\/vectors\.json: targets\.2: \{name\} is read from the address and is not in the target/;
    await finds(cases(''), dropped);
    const video = /watch\?v=([\w-]{11})"/.exec(clean.files.get(YV) ?? '')?.[1] ?? '';
    const { problems, warnings } = await checkTree(cases(['one.name', 'other-name'].map((n) => `"https://www.youtube.com/shorts/${n}/${video}",`).join('\n')));
    assert.deepEqual(problems.filter((p) => dropped.test(p)), []);
    assert.deepEqual(warnings.filter((w) => !w.includes('"more"')), ['networks/youtube/network.json: targets.2: {name} is not in the target: addresses that differ only there are one target']);
});

test('two entries that both need the page and can match one address are shown to the reviewers', async () => {
    const entry = /    \{\n      "kind": "message", "path": \["\{name\}", "\{message\}"\],[^]*?\n    \}/.exec(clean.files.get(T) ?? '')?.[0] ?? '';
    assert.notEqual(entry, '');
    const both = (path: string) => checkTree(changed([T, entry, `${entry},\n${entry.replace('["{name}", "{message}"]', path)}`]));
    const notes = async (path: string) => (await both(path)).warnings.filter((w) => w.includes('need the page'));
    assert.match((await notes('["{name}", "{message}"]')).join(), /^networks\/telegram\/network\.json: targets\.\d and targets\.\d: both need the page, and one address can match both: /);
    assert.deepEqual(await notes('["m", "{name}", "{message}"]'), []);
    assert.deepEqual((await checkTree(clean)).warnings.filter((w) => w.includes('need the page')), []);
});

test('names: letters that look the same, dots and spaces do not make another name; nor does a name of the register', async () => {
    for (const name of ['Telegram.', 'T\u0435legram', '\u0422elegram', 'tele-gram']) await finds(changed([Y, '"name": "YouTube"', `"name": "${name}"`]), /youtube\/network\.json: name ".*" is the name of telegram/);
    await finds(changed([Y, '"name": "YouTube"', '"name": "\u0425"']), /name "\u0425" is the name of twitter/);
    // Only the network that takes the name is told.
    assert.deepEqual((await checkTree(changed([Y, '"name": "YouTube"', '"name": "Telegram."']))).problems.filter((p) => p.includes('is the name of')), ['networks/youtube/network.json: name "Telegram." is the name of telegram']);
    // "YouTube" is also how a reader sees the host youtu.be: the first one is told too.
    assert.deepEqual((await checkTree(changed([T, '"name": "Telegram"', '"name": "YouTube"'], ['register.json', '"about": "Telegram"', '"about": "YouTube"']))).problems.filter((p) => p.includes('is the name of')), ['networks/telegram/network.json: name "YouTube" is the name of youtube', 'networks/youtube/network.json: name "YouTube" is the name of telegram']);
    // A host is a name too, whichever of the two comes first in the list.
    await finds(changed([T, '"name": "Telegram"', '"name": "X.com"']), /telegram\/network\.json: name "X\.com" is the name of twitter/);
    await finds(changed([Y, '"name": "YouTube"', '"name": "X.com"']), /youtube\/network\.json: name "X\.com" is the name of twitter/);
    for (const name of ['Nostr', 'Face Book']) await finds(changed([Y, '"name": "YouTube"', `"name": "${name}"`]), /youtube\/network\.json: name ".*" is the name of (nostr|facebook)/);
});

test('names: "l", "I" and "1" look the same, and so do "o" and "0"; an id counts as a name', async () => {
    for (const name of ['TeIegram', 'Te1egram', 'Te|egram']) await finds(changed([Y, '"name": "YouTube"', `"name": "${name}"`]), /youtube\/network\.json: name ".*" is the name of telegram/);
    await finds(changed([Y, '"name": "YouTube"', '"name": "Twltter"']), /name "Twltter" is the name of twitter/);
    await finds(changed([Y, '"name": "YouTube"', '"name": "N0str"']), /name "N0str" is the name of nostr/);
    await finds(changed([Y, '"rank": { "name": "youtube"', '"rank": { "name": "te1egram"']), /rank\.name "te1egram" is the name of telegram/);
    await finds(changed([Y, '"name": "YouTube"', '"name": "\u2715"']), /name "\u2715" has no letter and no digit/);
    for (const name of ['Te1egrarn', 'T3l3gram']) await finds(changed([Y, '"name": "YouTube"', `"name": "${name}"`]), /name ".*" is the name of telegram/);
    // A name that only holds another one can be right here: the reviewers see it.
    const { problems: held, warnings: seen } = await checkTree(changed([Y, '"name": "YouTube"', '"name": "Videos of Telegram"']));
    assert.ok(!held.some((p) => p.includes('the name of')));
    assert.ok(seen.includes('networks/youtube/network.json: name "Videos of Telegram" holds the name of telegram'), seen.join('\n'));
    // Which letters are used in a language is for people to judge: the reviewers see each one.
    const { problems, warnings } = await checkTree(changed([Y, '"name": "YouTube"', '"name": "Te\u026aegr\u00e0m"']));
    assert.ok(!problems.some((p) => p.includes('is the name of')));
    assert.deepEqual(warnings.filter((w) => !w.includes('"more"')), ['networks/youtube/network.json: name "Te\u026aegr\u00e0m" has U+026A U+00E0: look at each one next to the names that are here']);
});

test('register: each network without a definition says how its name is compared, and the others do not', async () => {
    const R = 'register.json';
    await finds(changed([R, '"definition": false, "name_is": "word"', '"definition": false']), /register\.json: poker: name_is must be "brand" or "word"/);
    await finds(changed([R, '"definition": true', '"definition": true, "name_is": "word"']), /register\.json: twitter: name_is must be left out/);
    await finds(changed([R, '"name_is": "word"', '"name_is": "verb"']), /schema/);
});

test('register: the ranges hold every number once, in order', async () => {
    const R = 'register.json';
    for (const [from, to] of [['"from": 10,', '"from": 11,'], ['"from": 10,', '"from": 9,'], ['"to": 239', '"to": 238'], ['"to": 255', '"to": 254'], ['"from": 0, "to": 9', '"from": 1, "to": 9'], ['"from": 0, "to": 9', '"from": 9, "to": 0']] as const) await finds(changed([R, from, to]), /register\.json: ranges must hold the numbers 0 to 255 once each, in order/);
});

test('test cases: what is not an address, or not one of the network, is found', async () => {
    await finds(changed([XV, '{ "address": "https://x.com/home" }', '{ "address": "https://xcom/home" }']), /none https:\/\/xcom\/home: .*an address of the network/);
    await finds(changed([XV, '{ "address": "https://x.com/home" }', '{ "address": "home" }']), /none home: .*an address of the network/);
    await finds(changed([XV, '"http://x.com/alice/status/1234567890123456789"', '"todo"']), /schema: forgery\.0 .*an address/);
    await finds(changed([XV, '"https://bit.ly/AbCdEf"', '"bit.ly/AbCdEf"']), /schema: short_link\.\d .*an address/);
    const only = (...forgery: string[]): Tree => ({ files: new Map([...clean.files, [XV, JSON.stringify({ ...JSON.parse(clean.files.get(XV) ?? '') as object, forgery })]]) });
    await finds(only('http://x.com/alice', 'https://a@x.com/alice'), /forgery: needs an address of another site that holds a host of the network/);
    await finds(only('https://x.com.other.example/alice', 'http://x.com/alice'), /forgery: needs .*user part/);
    await finds(only('https://x.com.other.example/alice', 'https://a@x.com/alice'), /forgery: needs .*http:/);
});

test('one target from two hosts or two address shapes: the author shows it', async () => {
    await finds(changed([X, '"hosts": ["x.com",', '"hosts": ["x.com", "x.example",']), /twitter\/vectors\.json: post: no group of "same" .*x\.example/, /twitter\/vectors\.json: profile: no group of "same" .*x\.example/);
    // Two shapes that are met by target cases, each alone.
    const { files } = changed([X, '{ "kind": "profile", "path": ["{handle}"]', '{ "kind": "post", "path": ["{handle}", "video", "{post}"], "profile": "{handle}", "post": "{post}", "claimed": ["profile"] },\n    { "kind": "profile", "path": ["{handle}"]']);
    const v = JSON.parse(clean.files.get(XV) ?? '') as { target: object[] };
    const target = [...v.target, { address: 'https://x.com/alice/video/42', kind: 'post', profile: 'alice', post: '42', claimed: ['profile'], permalink: 'https://x.com/alice/status/42' }];
    await finds({ files: new Map([...files, [XV, JSON.stringify({ ...v, target })]]) }, /post: no group of "same" shows targets\.1 on x\.com, .* next to targets\.0 on x\.com/);
    await finds(changed([XV, /\n\s*"https:\/\/x\.com\/alice\/status\/1234567890123456789\/photo\/1",/, ''], [XV, /\n\s*"https:\/\/x\.com\/alice\/status\/1234567890123456789\/photo\/1\?s=20",/, '']), /targets\.0: reads longer addresses \("more"\)/);
});

test('claimed: an entry that needs a page is answered too, and the whole definition is asked', async () => {
    const claims = (tree: Tree, file: string, entries: object[], pairs: string[][] = []): Tree => ({ files: new Map([...tree.files, [file, JSON.stringify({ ...JSON.parse(tree.files.get(file) ?? '') as object, claimed: { pairs, entries } })]]) });
    const good = [{ entry: 0, address: 'https://t.me/c/1234567890/4242', claimed: [] }, { entry: 1, address: 'https://t.me/example_channel/4242', claimed: [] }, { entry: 2, address: 'https://t.me/s/example_channel/4242', claimed: [] }];
    const T0 = (entries: object[]): Tree => claims(clean, TV, entries, [['https://t.me/c/1234567890/4242', 'https://t.me/c/1234567890/4243']]);
    const about = async (tree: Tree) => (await checkTree(tree)).problems.filter((p) => /claimed: (no case|entry|https|nonsense)/.test(p));
    assert.deepEqual(await about(T0(good)), []);
    assert.match((await about(T0(good.slice(0, 2)))).join('\n'), /claimed: no case for entry 2/);
    assert.match((await about(T0([...good.slice(0, 2), { entry: 2, address: 'https://t.me/s/example_channel/4242', claimed: ['post'] }]))).join('\n'), /claimed: entry 2 claims nothing, the case says post/);
    assert.match((await about(T0([...good.slice(0, 2), { entry: 2, address: 'nonsense', claimed: [] }]))).join('\n'), /claimed: nonsense is not read by entry 2/);
    assert.match((await about(T0([{ entry: 0, address: 'https://t.me/c/1234567890/4242?comment=7', claimed: [] }, ...good.slice(1)]))).join('\n'), /claimed: https:\/\/t\.me\/c\/1234567890\/4242\?comment=7 is read by entry 0, and refused by the definition/);
});

test('reserved words: each one is shown by a case that would change without it', async () => {
    await finds(changed([X, '"about", "account",', '"about", "account", "neverused",']), /twitter\/vectors\.json: vars\.handle\.not: no case of "none" shows what neverused is for/);
    const { problems } = await checkTree(changed([X, '"about", "account",', '"about", "account", "neverused",'], [XV, '{ "address": "https://x.com/home" }', '{ "address": "https://x.com/home" }, { "address": "https://x.com/NeverUsed" }']));
    assert.deepEqual(problems, []);
});

test('notes for the reviewers: longer addresses that are one target', async () => {
    assert.deepEqual((await checkTree(changed([X, '"path": ["{handle}"], "profile"', '"path": ["{handle}"], "more": true, "profile"'], [XV, '"https://x.com/alice/",', '"https://x.com/alice/", "https://x.com/alice/x",']))).warnings.filter((w) => w.includes('more')), ['networks/twitter/network.json: targets.0: "more": whatever follows {handle}/status/{post} is ignored, also a number', 'networks/twitter/network.json: targets.1: "more": whatever follows {handle} is ignored, also a number']);
});

test('a refused address in "none" states its reason', async () => {
    await finds(changed([YV, '"address": "https://www.youtube.com/playlist?list=PLexample", "reason": "not_an_item"', '"address": "https://www.youtube.com/playlist?list=PLexample"']), /is refused: write "reason": "not_an_item"/);
});

test('every resolver is asked: one that answers something else, or too little, is a problem', async () => {
    const other = (change: (answers: readonly unknown[]) => unknown[]): Engine => ({ name: 'other', answer: async (texts, questions) => { const a = await typescript.answer(texts, questions); return { ...a, answers: change(a.answers) as typeof a.answers }; } });
    for (const wrong of [other((a) => a.map((x, i) => (i === 0 ? null : x))), other((a) => a.slice(0, -1))]) {
        const { problems } = await checkTree(clean, [typescript, wrong]);
        assert.ok(problems.length > 0 && problems.every((p) => p.includes('other')), problems.join('\n'));
    }
});
