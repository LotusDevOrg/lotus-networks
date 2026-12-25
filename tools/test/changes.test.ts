import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkChanges } from '../lib/changes.ts';
import type { Tree } from '../lib/tree.ts';
import { changed, tree as base } from './tree.ts';

const V = 'networks/twitter/vectors.json', N = 'networks/twitter/network.json';
const edit = changed;
const line = '    { "address": "https://x.com/a", "kind": "profile", "profile": "a", "claimed": [], "permalink": "https://x.com/a" },\n';
const mark = (group: string, c: string) => [V, '  "target": [', `  "breaking": [{ "group": "${group}", "case": "${c}", "why": "a test" }],\n  "target": [`] as [string, string, string];

test('no change, a new case or a new network is fine', () => {
    assert.deepEqual(checkChanges(base, base), []);
    assert.deepEqual(checkChanges(base, edit([V, line, line + line.replaceAll('/a"', '/ab"').replace('"a"', '"ab"')])), []);
    const without = new Map([...base.files].filter(([f]) => !f.startsWith('networks/youtube/')));
    assert.deepEqual(checkChanges({ files: without }, base), []);
});

test('a target that changes or disappears is refused, unless it is marked', () => {
    const gone = [V, line, ''] as [string, string, string];
    assert.match(checkChanges(base, edit(gone))[0] ?? '', /twitter.*https:\/\/x\.com\/a: .*removed/);
    assert.deepEqual(checkChanges(base, edit(gone, mark('target', 'https://x.com/a'))), []);
    const other = [V, '"profile": "a", "claimed": []', '"profile": "a", "claimed": ["profile"]'] as [string, string, string];
    assert.match(checkChanges(base, edit(other))[0] ?? '', /twitter.*https:\/\/x\.com\/a: .*changed/);
    assert.deepEqual(checkChanges(base, edit(other, mark('target', 'https://x.com/a'))), []);
    for (const wrong of [mark('target', 'https://x.com/b'), mark('old', 'https://x.com/a')]) assert.deepEqual(checkChanges(base, edit(gone, wrong)).map((p) => /: (the case was removed|explains nothing)/.exec(p)?.[1]), ['the case was removed', 'explains nothing']);
});

test('a variant, a script on the chain and an old script are kept too', () => {
    assert.match(checkChanges(base, edit([V, '        "https://x.com/alice/",\n', '']))[0] ?? '', /https:\/\/x\.com\/alice\/: .*removed/);
    assert.match(checkChanges(base, edit([V, '"script": "6a0452414e4b51010105616c696365"', '"script": "6a0452414e4b51010105616c696366"']))[0] ?? '', /for https:\/\/x\.com\/alice.*changed/);
    assert.match(checkChanges(base, edit([V, '"direction": "against", "kind": "profile", "profile": "alice"', '"direction": "for", "kind": "profile", "profile": "alice"']))[0] ?? '', /6a0452414e4b0001.*changed/);
});

test('a case that moves between target and same keeps its meaning', () => {
    const moved = edit([V, '        "https://x.com/alice/",\n', ''], [V, line, line + '    { "address": "https://x.com/alice/", "kind": "profile", "profile": "alice", "claimed": [], "permalink": "https://x.com/alice" },\n']);
    assert.deepEqual(checkChanges(base, moved), []);
});

test('a network in use stays; one that is only proposed may change', () => {
    const without = (id: string): Tree => ({ files: new Map([...base.files].filter(([f]) => !f.startsWith(`networks/${id}/`))) });
    assert.match(checkChanges(base, without('twitter'))[0] ?? '', /twitter.*cannot be removed/);
    assert.deepEqual(checkChanges(base, without('youtube')), []);
    assert.match(checkChanges(base, edit([N, '"status": "active"', '"status": "proposed"']))[0] ?? '', /twitter.*active.*proposed/);
    assert.deepEqual(checkChanges(base, edit([N, '"status": "active"', '"status": "frozen"'])), []);
});

test('a number in use is never given to another network', () => {
    const R = 'register.json';
    assert.match(checkChanges(base, edit([R, '"number": 2, "name": "nostr"', '"number": 2, "name": "other"']))[0] ?? '', /0x02.*nostr/);
    assert.match(checkChanges(base, edit([R, '"number": 1, "name": "twitter", "state": "active"', '"number": 1, "name": "twitter", "state": "reserved"']))[0] ?? '', /0x01.*active.*reserved/);
    // Nor is a number that is only held.
    assert.match(checkChanges(base, edit([R, '"number": 10, "name": "youtube"', '"number": 10, "name": "yt"']))[0] ?? '', /0x0a.*youtube/);
    assert.match(checkChanges(base, edit([R, '"id": "facebook", "number": 8, "name": "facebook"', '"id": "other", "number": 8, "name": "other"']))[0] ?? '', /0x08.*facebook/);
    assert.match(checkChanges(base, edit([R, '"name": "facebook", "state": "reserved"', '"name": "facebook", "state": "proposed"']))[0] ?? '', /0x08.*reserved.*proposed/);
});

test('an address that gives a target with its page is kept too', () => {
    const T = 'networks/telegram/vectors.json';
    const edited = [T, '"profile": "-1001001234567"', '"profile": "-1001234567"'] as [string, string, string];
    assert.match(checkChanges(base, edit(edited))[0] ?? '', /telegram.*https:\/\/t\.me\/example_channel\/4242 .*changed/);
    const page = (JSON.parse(base.files.get(T) ?? '') as { page_id: { page: object }[] }).page_id[0]?.page;
    const explained = (named: object) => checkChanges(base, edit(edited, [T, '  "target": [', `  "breaking": [${JSON.stringify({ group: 'page_id', case: 'https://t.me/example_channel/4242', ...named, why: 'a test' })}],\n  "target": [`]));
    assert.deepEqual(explained({ page }), []);
    // One page explained says nothing of the others: the page has to be named.
    assert.match(explained({}).join('\n'), /page_id https:\/\/t\.me\/example_channel\/4242 .*"data-post".*changed/);
    assert.match(checkChanges(base, edit([T, 'https://t.me/s/Example_Channel/4242?before=5000', 'https://t.me/s/Example_Channel/4242']))[0] ?? '', /before=5000.*removed/);
});

const T = 'networks/telegram/network.json', TV = 'networks/telegram/vectors.json';
/** The working copy with cases taken out of vectors.json, as a change that hides them would do. */
function without(tree: Tree, file: string, group: string, gone: (c: Record<string, unknown>) => boolean): Tree {
    const v = JSON.parse(tree.files.get(file) ?? '') as Record<string, Record<string, unknown>[]>;
    const kept = v[group]?.filter((c) => !gone(c)) ?? [];
    assert.ok(kept.length < (v[group]?.length ?? 0), `no such case in ${group}`);
    return { files: new Map([...tree.files, [file, JSON.stringify({ ...v, [group]: kept })]]) };
}
const listed = (tree: Tree, file: string, ...cases: object[]): Tree => {
    const v = JSON.parse(tree.files.get(file) ?? '') as object;
    return { files: new Map([...tree.files, [file, JSON.stringify({ ...v, breaking: cases.map((c) => ({ ...c, why: 'a test' })) })]]) };
};

test('a loosened check of a page is a changed meaning, even when its case is taken out', () => {
    const link = 'https://t.me/example_channel/4242';
    // Without the check on "p", the two attributes may be about two messages.
    const loose = edit([T, ',\n          { "field": "p", "is": "{message}" }', '']);
    assert.match(checkChanges(base, loose).join('\n'), /telegram.*page_id https:\/\/t\.me\/example_channel\/4242.*gave no target.*now gives .*-1001001234567/);
    const hidden = without(loose, TV, 'page_id', (c) => c['target'] === null);
    assert.match(checkChanges(base, hidden).join('\n'), /telegram.*page_id https:\/\/t\.me\/example_channel\/4242.*gave no target.*now gives .*-1001001234567/);
    // Every page that now gives something else has to be named; one of them is not enough.
    const open = checkChanges(base, hidden).filter((p) => p.includes(link)).length;
    const pages = (JSON.parse(base.files.get(TV) ?? '') as { page_id: { address: string; page: object }[] }).page_id.filter((c) => c.address === link).map((c) => c.page);
    const left = (named: object[]): number => checkChanges(base, listed(hidden, TV, ...named.map((page) => ({ group: 'page_id', case: link, page })))).filter((p) => p.includes(link) && !p.includes('explains nothing')).length;
    const [one, ...others] = pages.filter((page) => left([page]) === open - 1);
    assert.ok(open > 1 && one !== undefined);
    assert.equal(others.length, open - 1);
    assert.equal(left([one, ...others]), 0);
});

test('an address that gave no target and now gives one is reported, in every group', () => {
    const home = without(edit([N, '"help", "home", "i",', '"help", "i",']), V, 'none', (c) => String(c['address']).startsWith('https://x.com/home'));
    assert.match(checkChanges(base, home).join('\n'), /twitter.*none https:\/\/x\.com\/home: gave no target, now gives .*"home"/);
    const lookAlike = edit([N, '"hosts": ["x.com",', '"hosts": ["x.com.other.example", "x.com",']);
    assert.match(checkChanges(base, lookAlike).join('\n'), /twitter.*forgery https:\/\/x\.com\.other\.example\/.*: gave no target, now gives/);
});

test('an address that gave a target and gives another is reported from the definition, whatever the cases say', () => {
    const exact = edit([N, '"max": 15, "case": "lower"', '"max": 15, "case": "exact"']);
    assert.match(checkChanges(base, exact).join('\n'), /twitter.*same https:\/\/x\.com\/Alice.*: gave .*"alice".*now gives .*"Alice"/);
});

test('the new cases are asked too: a target that ends is reported, one that starts is a note', () => {
    const none = (address: string): [string, string, string] => [V, '  "none": [\n', `  "none": [\n    { "address": "${address}" },\n`];
    const word: [string, string, string] = [N, '"not": [', '"not": ["zebra", '];
    assert.match(checkChanges(base, edit(word, none('https://x.com/zebra')))[0] ?? '', /none https:\/\/x\.com\/zebra: gave .*"zebra".*, now gives no target/);
    assert.deepEqual(checkChanges(base, edit(word, none('https://x.com/zebra'), mark('none', 'https://x.com/zebra'))), []);

    const notes: string[] = [];
    const host: [string, string, string] = [N, '"hosts": [', '"hosts": ["m.x.com", '];
    assert.deepEqual(checkChanges(base, edit(host, [V, '        "https://x.com/alice/",\n', '        "https://x.com/alice/",\n        "https://m.x.com/alice",\n']), notes), []);
    assert.deepEqual(notes, ['networks/twitter: gave no target, now a vote is possible: https://m.x.com/alice']);
});

test('another reason for no target is not a changed meaning', () => {
    assert.deepEqual(checkChanges(base, edit([T, '{ "path": ["joinchat"], "more": true, "reason": "not_an_item" }', '{ "path": ["joinchat"], "more": true, "reason": "needs_lookup" }'])), []);
});

test('an explanation is used once: one that was there before explains nothing new', () => {
    const c = { group: 'target', case: 'https://x.com/a' };
    const gone = without(base, V, 'target', (t) => t['address'] === c.case);
    const before = listed(base, V, c);
    assert.deepEqual(checkChanges(before, before), []);
    assert.match(checkChanges(before, listed(gone, V, c)).join('\n'), /https:\/\/x\.com\/a: .*removed/);
    assert.deepEqual(checkChanges(before, listed(gone, V, { ...c, why: 'x' }, { ...c, case: c.case })).filter((p) => p.includes('explains nothing')), []);
    // One that is new and fits no change is a mistake of its author.
    assert.match(checkChanges(base, before).join('\n'), /breaking: target https:\/\/x\.com\/a: explains nothing/);
});

test('every address of the cases is asked again, also those of not_the_same and claimed', () => {
    const lost = (word: string): Tree => edit([N, '"about", "account",', `"about", "account", "${word}",`]);
    const pairs: Tree = { files: new Map([...base.files, [V, JSON.stringify({ ...JSON.parse(base.files.get(V) ?? '') as object, not_the_same: [['https://x.com/alice_', 'https://x.com/alice__']] })]]) };
    assert.match(checkChanges(pairs, { files: new Map([...pairs.files, [N, lost('alice_').files.get(N) ?? '']]) }).join('\n'), /twitter: not_the_same https:\/\/x\.com\/alice_: gave .*"alice_".*now gives no target/);
    const v = JSON.parse(base.files.get(V) ?? '') as { claimed: { pairs: string[][] } };
    const claims: Tree = { files: new Map([...base.files, [V, JSON.stringify({ ...v, claimed: { ...v.claimed, pairs: [['https://x.com/carol/status/42', 'https://x.com/dave/status/42']] } })]]) };
    assert.match(checkChanges(claims, { files: new Map([...claims.files, [N, lost('dave').files.get(N) ?? '']]) }).join('\n'), /twitter: claimed https:\/\/x\.com\/dave\/status\/42: gave .*now gives no target/);
});

test('a state that cannot be compared is a problem, not a pass', () => {
    assert.match(checkChanges({ files: new Map() }, base).join('\n'), /no networks/);
    const broken = (file: string, text: string): Tree => ({ files: new Map([...base.files, [file, text]]) });
    assert.throws(() => checkChanges(broken(N, '{'), base), { message: /before this change: networks\/twitter\/network\.json: not JSON/ });
    // A definition that a stricter rule refuses now: its cases say what it gave.
    const before = broken(N, (base.files.get(N) ?? '').replace('"spec": 1', '"spec": 1, "x": 1'));
    const notes: string[] = [];
    assert.deepEqual(checkChanges(before, base, notes), []);
    assert.match(notes.join('\n'), /^networks\/twitter\/network\.json: as it was before this change, it does not load any more \(x: unknown field\)/);
    const home = without(edit([N, '"help", "home", "i",', '"help", "i",']), V, 'none', (c) => String(c['address']).startsWith('https://x.com/home'));
    assert.match(checkChanges(before, home).join('\n'), /twitter: none https:\/\/x\.com\/home: gave no target, now gives/);
});

test('what was explained is a note for the reviewers', () => {
    const c = { group: 'target', case: 'https://x.com/a' };
    const notes: string[] = [];
    assert.deepEqual(checkChanges(base, listed(without(base, V, 'target', (t) => t['address'] === c.case), V, c), notes), []);
    assert.deepEqual(notes, ['networks/twitter/vectors.json: changed on purpose: target https://x.com/a: a test']);
});

test('a frozen network is protected like an active one', () => {
    const frozen = edit([N, '"status": "active"', '"status": "frozen"']);
    assert.match(checkChanges(frozen, edit([N, '"status": "active"', '"status": "frozen"'], [N, '"max": 15, "case": "lower"', '"max": 15, "case": "exact"'])).join('\n'), /twitter.*now gives/);
});

test('an address that must need the page, or a short link, starts to give a target', () => {
    assert.match(checkChanges(base, edit([N, '"hosts": ["x.com",', '"hosts": ["bit.ly", "x.com",'])).join('\n'), /short_link https:\/\/bit\.ly\/AbCdEf: gave no target, now gives/);
    // The link alone: only the cases of page_id have it here.
    const link = 'https://t.me/example_channel/4242';
    const before = without(base, TV, 'none', (c) => c['address'] === link);
    const files = new Map(before.files);
    const T = 'networks/telegram/network.json';
    files.set(T, (files.get(T) ?? '').replace('  "targets": [', '  "targets": [\n    { "kind": "channel", "path": ["{name}", "{message}"], "profile": "n:{name}", "claimed": [] },').replace(/,\n {4}\{ "path": \["\{name\}"\], "more": true, "reason": "needs_lookup" \}/, '').replace('"permalink": {', '"permalink": {\n    "channel": "https://t.me/s/{name}",'));
    assert.match(checkChanges(before, { files }).join('\n'), /page_id https:\/\/t\.me\/example_channel\/4242: gave no target, now gives/);
});

test('a number in use is not taken out of the register', () => {
    const R = 'register.json';
    assert.match(checkChanges(base, edit([R, /\n.*"id": "nostr".*/, ''])).join('\n'), /0x02.*nostr/);
});
