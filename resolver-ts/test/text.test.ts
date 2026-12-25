import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadDefinitions, resolve, resolveText } from '../src/index.ts';
import { demo, load } from './demo.ts';

const defs = load(demo());
const P = 'https://demo.example/@alice/42';
const said = (text: string): string => {
    const r = resolveText(defs, text);
    return r.result === 'target' ? `${r.target.profile}/${r.target.post ?? ''}` : r.result === 'refused' ? r.reason : r.result;
};

test('a link among words', () => {
    for (const t of [
        P, `  ${P}\n`, `Look at this ${P} wow`, `(${P})`, `${P}.`, `${P}, really?`, `"${P}"`, `<${P}>`, `see:${P}`, `${P}!!`, `${P}\u00a0!`, `${P}\u202f!`, `\u3000${P}\u3000`,
        `\u770b${P} `, `*${P}*`, `[here](${P})`, `HTTPS://DEMO.EXAMPLE/@alice/42`, `${P}?s=20`,
    ]) assert.equal(said(t), 'alice/42', JSON.stringify(t));
});

test('more than one link: the app cannot know which one is meant', () => {
    for (const other of [
        'https://demo.example/@bob/42', 'https://demo.example/@alice', 'https://go.demo.example/AbC123', 'https://other.example/x', 'https://demo.example/about',
        `http${P.slice(5)}`, 'ftp://other.example/x', `${P}\u2026`, `${P}...`, `${P}\u0439`, 'https://demo.example:443/@bob/42', `x${P}`, `"a"=${P}`, 'demo.example/@bob/42', 'WWW.Demo.example/@bob', '(demo.example/@bob/42)',
    ]) for (const t of [`${other} ${P}`, `${P} ${other}`, `a ${other}\nb ${P} c`]) assert.equal(said(t), 'several_targets', JSON.stringify(t));
    assert.equal(said(`[demo.example/@bob/42](${P})`), 'several_targets');
});

test('a link that is repeated is one target, when every link can be read and gives it', () => {
    for (const t of [`${P} ${P}`, `A title ${P}\n\n${P}`, `${P}, ${P}.`, `${P} https://www.demo.example/@Alice/42?s=1 (${P})`]) assert.equal(said(t), 'alice/42', t);
    // The same post through an address that claims less: the claim stays.
    const view = 'https://demo.example/view?u=alice&n=42';
    for (const t of [`${P} ${view}`, `${view} ${P}`]) { const r = resolveText(defs, t); assert.deepEqual(r.result === 'target' && r.target.claimed, ['profile'], t); }
    // One that cannot be read, or that gives none, spoils it; so does the same refusal twice.
    for (const t of [`${P} ${P}...`, `${P}\u200bx ${P}`, `${P} ${P} http${P.slice(5)}`, `${P} ${P} demo.example/@alice/42`, `${P} ${P} https://other.example/`, 'https://go.demo.example/AbC123 https://go.demo.example/AbC123', `${P} `.repeat(33)]) assert.equal(said(t), 'several_targets', JSON.stringify(t).slice(0, 90));
    assert.equal(said(`${P} `.repeat(32)), 'alice/42');
});

test('two links in one word: the app cannot know which one is meant', () => {
    const [alice, bob] = ['https://demo.example/@alice', 'https://demo.example/@bob'];
    for (const t of [
        `[${bob}?s=20](${alice})`, `[${bob}](${alice})`, `${bob}?s=20${alice}?s=20`, `${bob}#a;${alice}`, `${bob}?u=${alice}`, `${bob}#${alice}`, `${bob}${alice}`, `${bob},${alice}`, `${bob}/${alice}`,
        `https://other.example/${P}`, `https://other.example/?u=${P}`, `https://other.example,${P}`,
        // without its https, or with the host run into the word before it
        `${bob}?s=20demo.example/@alice`, `${bob}#www.demo.example/@alice`, `${bob}?u=//demo.example/@alice`, `${bob}?s=20https:/demo.example/@alice`, `wowdemo.example/@bob,${alice}`,
        // written with percent signs, once or more
        `${bob}?u=https%3A%2F%2Fdemo.example%2F@alice`, `${bob}?u=https%3a//other.example`, `${bob}?u=https%253A%252F%252Fother.example`, `${bob}?u=demo.example%25252F@alice`, `${bob}?u=%44emo.example/@alice`,
        ...['?u=', '#', '/42/', '?)'].flatMap((mark) => ['demo.example:443/@alice', 'demo.example./@alice', 'demo.example.:443/@alice', 'https:\\\\demo.example\\@alice', 'https:%5C%5Cdemo.example%5C@alice', 'https:&#47;&#47;demo.example&#47;@alice', 'demo.example&#x2F;@alice', 'demo.example%26%2347%3B@alice'].map((other) => `${bob}${mark}${other}`)),
        `u=https%3A%2F%2Fdemo.example%2F@alice ${bob}`, ...['%0A', '%00', '%7F', '%80', '%E3%80%82', '%25E3%2580%2582', '%ff'].flatMap((c) => [`${c}demo.example/@alice ${bob}`, `see%20${c}demo.example/@alice ${bob}`]), `${bob} foo:/./bar`,
        // a port without its number, and a character by its number or name, as in the source of a page
        ...['?u=', '#', '/42/'].flatMap((mark) => ['demo.example:/@alice', 'demo.example.:/@alice', 'demo.example%3A/@alice', 'demo.example&#047;@alice', 'demo.example&#x002f;@alice', 'demo.example&#X2F;@alice', 'demo.example&#47@alice', 'demo.example&sol;@alice', 'demo.example&#92;@alice', 'demo.example&bsol;@alice', 'demo.example&colon;443&sol;@alice', 'demo&period;example/@alice', '&#100;emo.example/@alice', '&#68;emo.example/@alice', 'demo.example&amp;sol;@alice', 'demo.example&amp;amp;#47;@alice', 'demo.example%26sol%3B@alice', 'https&#58;//other.example', 'https&colon;&sol;&sol;other.example', 'https:/.//other.example'].map((other) => `${bob}${mark}${other}`)),
    ]) assert.equal(said(t), 'several_targets', t);
});

test('random: two links glued in any way never give one of the two', () => {
    let seed = 20261224;
    const below = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
    const pick = <T>(from: readonly T[]): T => from[below(from.length)]!;
    const paths = ['demo.example/@alice', 'demo.example/@bob', 'www.demo.example/@bob/42', 'demo.example/@alice/42', 'DEMO.example/view?u=alice&n=42', 'demo.example/g/ab:alice', 'demo.example/r/1234567890/42', 'go.demo.example/AbC123', 'demo.example/about'];
    const more = ['', '', '?s=20', '#top', '/', '?a=1&b=', '?w'];
    const forms: ((link: string) => string)[] = [
        ...Array.from({ length: 6 }, () => (l: string) => `https://${l}`), (l) => `HTTPS://${l}`, (l) => `http://${l}`, (l) => l, (l) => `//${l}`,
        (l) => encodeURIComponent(`https://${l}`), (l) => encodeURIComponent(encodeURIComponent(`https://${l}`)), (l) => encodeURIComponent(l),
        (l) => l.replace('/', ':443/'), (l) => l.replace('/', './'), (l) => `https:\\\\${l.replace('/', '\\')}`, (l) => `https://${l}`.replaceAll('/', '&#47;'),
        (l) => l.replace('/', ':/'), (l) => l.replaceAll('/', '&#047;'), (l) => l.replaceAll('/', '&sol;'), (l) => l.replaceAll('/', '&#92;'),
    ];
    const glue = ['', '', ',', ';', '.', ':', '|', '&', '&u=', '?u=', '#', '=', '/', '](', ')(', "'", '_', '~', '*', '-', '@', '%20', '\u200b', '\u2026', '\u3002', ' ', '\n', '"', '>'];
    const around = [['', ''], ['', ''], ['(', ')'], ['[', ')'], ['_', '_'], ['see ', ' now'], ['"', '"'], ['*', '*']] as const;
    let [both, equal] = [0, 0];
    for (let i = 0; i < 20000; i++) {
        const [a, b] = [pick(paths) + pick(more), pick(paths) + pick(more)];
        const [open, close] = pick(around);
        const t = `${open}${pick(forms)(a)}${pick(glue)}${pick(forms)(b)}${close}`;
        const r = resolveText(defs, t);
        if (r.result !== 'target') continue;
        both++;
        const [x, y] = [resolve(defs, `https://${a}`), resolve(defs, `https://${b}`)];
        const same = x.result === 'target' && y.result === 'target' && [x, y].every(({ target }) => target.kind === r.target.kind && target.profile === r.target.profile && target.post === r.target.post);
        assert.ok(same, `${JSON.stringify(t)} gives ${r.target.profile}/${r.target.post ?? ''}`);
        equal++;
    }
    assert.ok(equal > 20 && both === equal, `${equal} of ${both}`);
});

test('a character by its number or name that is no slash, dot or colon of a link changes nothing', () => {
    for (const t of [`${P}?a=1&amp;b=2`, `${P}?a=1&b=&#39;x&#39;`, `${P}?a=&#471;`, `${P}?a=demo.example&#4711;b`, `${P}?a=demo.example&solar;b`, `${P}?a=demo.example&#;b`, `${P}?a=demo.example&#x;b`, `${P}?a=demo.example&#10;b`, `${P}#&`, `${P}?a=demo.example&amp;b`]) assert.equal(said(t), 'alice/42', t);
    // 1201 is no "x" in front of a 1.
    const d = load(demo({ hosts: ['demo.example', 'www.demo.example', 'go.demo.example', 'x1.example'] }));
    for (const [other, result] of [['&#120;1.example/', 'several_targets'], ['&#1201.example/', 'target']] as const) assert.equal(resolveText(d, `${P}?a=${other}`).result, result, other);
});

test('known: ordinary texts with one link that give no target, so the user pastes the link alone', () => {
    const texts = {
        no_match: [`${P}'s replies`, `<${P}|Alice>`, `7,${P},alice`],
        bad_address: [`Look at ${P}...`, `Look at ${P}\u2026`, `[url]${P}[/url]`, `[url=${P}]Alice[/url]`, P.slice('https://'.length), P.replace('https:', 'http:')],
        several_targets: [`https://other.example/url?q=${encodeURIComponent(P)}`, `${P}?ref=mydemo.example/alice`],
    };
    for (const [result, list] of Object.entries(texts)) for (const t of list) assert.equal(said(t), result, t);
});

test('words that only look a little like links do not count', () => {
    for (const t of [`Node.js/React ${P}`, `via demo.example: ${P}`, `24.12.2026/x and/or 1/2 ${P}`, `me@demo.example ${P}`, `AC/DC ${P}`, `not-demo.example/x ${P}`, `demo.example.other/x ${P}`]) assert.equal(said(t), 'alice/42', t);
});

test('a closing character that could belong to the id is a doubt', () => {
    const d = load(demo({ vars: { ...(demo()['vars'] as object), user: { chars: 'a-z.', min: 2, max: 10, case: 'exact' } } }));
    const read = (t: string) => { const r = resolveText(d, t); return r.result === 'target' ? r.target.profile : r.result; };
    assert.equal(read('https://demo.example/@al.ice'), 'al.ice');
    assert.equal(read('https://demo.example/@al.ice!'), 'al.ice');
    assert.equal(read('https://demo.example/@al.ice.'), 'several_targets');
});

test('emphasis around a link is not a part of it, and leaves a doubt when it could be', () => {
    for (const mark of ['_', '~', '*', '__', '**', '~~', '_*']) assert.equal(said(`${mark}${P}${[...mark].reverse().join('')}`), 'alice/42', mark);
    for (const t of ['_see https://demo.example/@alice_', '__see https://demo.example/@alice__', '(_see_, _https://demo.example/@alice_)', '*_see https://demo.example/@alice_*']) assert.equal(said(t), 'several_targets', t);
    // Whatever stands before the mark, when it is not a part of a word.
    for (const before of ['', ' ', '-', '#', '\u2014', '\u00ab', '\u201c', '\u2022', '\ud83d\udc4d', '(', '/', '1. -']) for (const mark of ['_', '~']) assert.equal(said(`${before}${mark}see https://demo.example/@alice${mark}`), mark === '_' ? 'several_targets' : 'alice/', `${before}${mark}`);
    for (const t of ['https://demo.example/@alice_', 'see https://demo.example/@alice_ now', 'snake_case https://demo.example/@alice_', '_ https://demo.example/@alice_']) assert.equal(said(t), 'alice_/', t);
});

test('a refused link gives its reason', () => {
    assert.deepEqual(resolveText(defs, 'x https://go.demo.example/AbC123 y'), { result: 'refused', network: 'demo', reason: 'short_link' });
});

test('a link that cannot be read, is part of something else, or was cut, gives no target', () => {
    for (const t of ['', 'no link', 'demo.example', 'and/or', 'https:/ /']) assert.equal(said(t), 'no_link', JSON.stringify(t));
    for (const t of [
        'demo.example/@alice/42', `http${P.slice(5)}`, `x${P}`, `other.example/?u=${P}`, `other.example/${P}`, `${P}...`, `${P}..`, `${P}\u2026`, `${P}\u0439`, `${P}\\x`,
    ]) assert.equal(said(t), 'bad_address', JSON.stringify(t));
});

const A = 'https://demo.example/@alice';

test('the texts of conformance/texts.json give the answers it says', () => {
    const { networks, texts } = JSON.parse(readFileSync(new URL('../../conformance/texts.json', import.meta.url), 'utf8')) as { networks: string[]; texts: Record<string, [string, string][]> };
    const { definitions, errors } = loadDefinitions(networks.map((id) => readFileSync(new URL(`../../networks/${id}/network.json`, import.meta.url), 'utf8')));
    assert.deepEqual(errors, []);
    const wrong: string[] = [];
    for (const [group, list] of Object.entries(texts)) for (const [text, expected] of list) {
        const r = resolveText(definitions, text);
        const answer = r.result === 'target' ? `${r.target.network}:${r.target.profile}${r.target.post === null ? '' : `/${r.target.post}`}` : r.result === 'refused' ? `refused:${r.reason}` : r.result;
        if (answer !== expected) wrong.push(`${group}: ${JSON.stringify(text)} gives ${answer}, not ${expected}`);
    }
    assert.deepEqual(wrong, []);
});

const MARKS = ['\u3002', '\u3001', '\uff0c', '\uff01', '\uff1f', '\uff1b', '\u300d', '\u300f', '\uff09', '\u3011', '\u300b', '\u201d', '\u201c', '\u2019', '\u00bb', '\u203a'];

/** The lists of spec/DEFINITION.md: marks, letters, those of the letters that are not right behind a number, unseen ones. */
function characterLists(): string[] {
    const spec = readFileSync(new URL('../../spec/DEFINITION.md', import.meta.url), 'utf8').split('### Characters behind a link')[1] ?? '';
    return (spec.split('\n## ')[0] ?? '').split('\n- ').slice(1);
}

test('a mark that is not ASCII ends the link, when only marks follow in the word', () => {
    for (const mark of MARKS) for (const link of [P, A]) {
        const expected = link === P ? 'alice/42' : 'alice/';
        for (const t of [`${link}${mark}`, `(${link})${mark}`, `\u300c${link}${mark}`, `${link}${mark} ok`, `${link}${mark}\n/42`, `${link}${mark}\u3000\u3042`, `${link}${mark}"/42`, `${link}${mark}\u300d`, `${link}${mark}),`, `${link}${mark}?!`, `${link}?s=20${mark}`, `${link}/${mark}`, `${link}?${mark}`, `${link}${mark}\u200b`, `${link}\u200b${mark}`]) assert.equal(said(t), expected, JSON.stringify(t));
        assert.equal(said(`${link}${mark}${'!'.repeat(63)}`), expected);
        assert.equal(said(`${link}${mark}${'!'.repeat(64)}`), 'bad_address');
        // Whatever else stands there may belong to the address, or say that it was cut short.
        for (const more of ['a', 'Z', '7', '/', '/42', '#', '&', '=', '%', '\\', '-', '_', '~', '@', '+', '(', '[', '$', '...', '\u3002.', '\u3042', '\u4e00', '\uac00', '\uff41', '\uff17', '\uff0f', '\u0430', '\u00e9', '\u0301', '\u2026', '\u2014', '\u2192', '\ud83d\ude02', '\u25cb', '\ud800', '\u202e', '\u00ad']) for (const between of ['', '\u200b', '\u300d', ')'])
            assert.equal(said(`${link}${mark}${between}${more}`), 'bad_address', JSON.stringify([link, mark, between, more]));
    }
});

test('Japanese, Chinese and Korean letters may follow at once, right behind the number of a post', () => {
    const R = 'https://demo.example/r/1234567890/42';
    for (const word of ['\u3092\u898b\u3066', '\u30c6\u30b9\u30c8', '\u5f88\u597d', '\ub97c \ubcf4\uc138\uc694', '\u3092\u898b\u305f\uff1f', '\u3092\u300c\u898b\u3066\u300d)', '\u3068\u4e00\u30ce\u702c\u30fc', '\u3092\u200b\u898b\u3066', `\u3092${'\u898b'.repeat(200)}`, '\u3092 /42']) {
        for (const [link, expected] of [[P, 'alice/42'], ['https://demo.example/view?u=alice&n=42', 'alice/42'], [R, '-1001234567890/42']] as const) assert.equal(said(`${link}${word}`), expected, JSON.stringify([link, word]));
        // Behind a name, however long, a parameter, a closing character or a mark, they may belong to it.
        for (const link of [A, 'https://demo.example/@abcdefghij', `${A}?s=20`, `${A}#`, `${A}/`, `${P}?s=20`, `${P}?s=42`, `${P}#42`, `${P}/`, `${P})`, `${P}.`, `${P}\u3002`, `${P}\u200b`, 'https://demo.example/g/garden:alice']) assert.equal(said(`${link}${word}`), 'bad_address', JSON.stringify([link, word]));
        for (const more of ['a', '7', '/', '#', '&', '=', '%', '-', '_', '@', '(', '..', '\u3002\u3002', '\uff17', '\uff0f', '\u2026', '\ud83d\ude02', '\u0430']) if (!word.includes(' ')) assert.equal(said(`${P}${word}${more}`), 'bad_address', JSON.stringify([word, more]));
    }
    // One that looks like a digit, a dash, a slash or a box, or is a number.
    const notFirst = new Set((characterLists()[2] ?? '').match(/[^\0-\x7f]/g));
    assert.ok(notFirst.size > 50);
    for (const c of ['\u3007', ...notFirst]) assert.equal(said(`${P}${c}\u3042`), 'bad_address', c);
    for (const c of notFirst) for (const beside of [-1, 1]) {
        const next = String.fromCodePoint((c.codePointAt(0) ?? 0) + beside);
        if (/[\u3041-\u3096\u30a1-\u30fa\u4e00-\u9fff]/.test(next) && !notFirst.has(next)) assert.equal(said(`${P}${next}\u3042`), 'alice/42', next);
    }
    // A letter could go on with an id that only looks like a number.
    const base36 = load(demo({ vars: { ...(demo()['vars'] as object), number: { chars: '0-9a-z', min: 1, max: 12, case: 'lower', codec: 'base36-u64' } } }));
    assert.equal(resolveText(base36, 'https://demo.example/@alice/7').result, 'target');
    assert.equal(resolveText(base36, 'https://demo.example/@alice/7\u3092').result, 'bad_address');
    // Nor when the page behind the number and a letter is refused with a reason.
    const refused = load(demo({ refuse: [...(demo()['refuse'] as object[]), { path: ['@{user}', '42x'], reason: 'not_an_item' }] }));
    assert.equal(resolveText(refused, 'https://demo.example/@alice/43\u3092').result, 'target');
    assert.equal(resolveText(refused, 'https://demo.example/@alice/42\u3092').result, 'bad_address');
    // Nor behind another number that is not in the target, also when it is the same one.
    const { more: _, ...post } = (demo()['targets'] as Record<string, unknown>[])[0] ?? {};
    const photo = load(demo({ vars: { ...(demo()['vars'] as object), photo: { chars: '0-9', min: 1, max: 2, case: 'exact' } }, targets: [post, { ...post, path: ['@{user}', '{number}', 'photo', '{photo}'] }, ...(demo()['targets'] as object[]).slice(1)] }));
    assert.equal(resolveText(photo, 'https://demo.example/@alice/1/photo/1').result, 'target');
    assert.equal(resolveText(photo, 'https://demo.example/@alice/1/photo/1\u3092').result, 'bad_address');
    // Nor behind an id of letters, also when it has its full length: this is for numbers only.
    const three = load(demo({ vars: { ...(demo()['vars'] as object), number: { chars: '0-9a-z', min: 3, max: 3, case: 'lower', codec: 'base36-u64' } } }));
    for (const id of ['abc', 'a42']) {
        assert.equal(resolveText(three, `https://demo.example/@alice/${id}`).result, 'target', id);
        assert.equal(resolveText(three, `https://demo.example/@alice/${id}\u3092`).result, 'bad_address', id);
    }
});

test('what nobody sees ends the link at the end of its word only', () => {
    for (const hidden of ['\u200b', '\u200e', '\u200f', '\u2060', '\u2069', '\ufeff', '\u200d\u200b']) for (const link of [P, A]) {
        const expected = link === P ? 'alice/42' : 'alice/';
        for (const t of [`${link}${hidden}`, `\u2068${link}${hidden}`, `${link}${hidden} ok`, `${link}${hidden}.`, `(${link}${hidden})`, `${link}${hidden}\u3002`, `${link}${hidden}${'!'.repeat(64)}`]) assert.equal(said(t), expected, JSON.stringify(t));
        // Behind such a character too, dots say that the link was cut short, and a mark of emphasis may belong to it.
        for (const t of [`${link}${hidden}...`, `${link}${hidden}..`, `${link}${hidden}.\u200b.`, `${link}.${hidden}.`, `${link}${hidden}*...`, `${link}${hidden}\u201d...`, `${link}${hidden}_`, `_${link}${hidden}_`, `${link}${hidden}~`, `${link}${hidden}${'!'.repeat(65)}`]) assert.equal(said(t), 'bad_address', JSON.stringify(t));
        for (const t of [`${link}${hidden}2`, `${link}${hidden}/42`, `${link}${hidden}bob`, `${link}${hidden}\u0441`, `${link}${hidden}\u3092`, `${link}${hidden}\u2026`, `${link}${hidden}\u3002bob`]) assert.equal(said(t), 'bad_address', JSON.stringify(t));
    }
    assert.equal(said('https://demo.example/@ali\u200bce'), 'bad_address');
});

test('other characters that are not ASCII never end a link: it could be another one', () => {
    for (const c of ['\u2026', '\u2025', '\u0435', '\u00e9', '\u0301', '\u0661', '\uff11', '\u00b2', '\u2460', '\u2776', '\ufe0f\u20e3', '\uff0f', '\u2044', '\u2215', '\uff0e', '\uff3f', '\uff0d', '\u2010', '\u2011', '\u2013', '\u2014', '\u2212', '\uff1a', '\uff20', '\uff05', '\u202e', '\u0085', '\ud835\udfcf', '\ud800', '\udc00', '\u2192', '\u2022', '\u2605', '\u25a0', '\u2764\ufe0f', '\u2b50', '\ud83d\ude02', '\ud83c\uddeb\ud83c\uddf7'])
        for (const link of [P, A]) for (const t of [`${link}${c}`, `${link}${c}x`, `${link}.${c}`, `${link}${c} ok`]) assert.equal(said(t), 'bad_address', JSON.stringify(t));
});

test('the characters behind a link are those of the list in spec/DEFINITION.md', () => {
    const lists = characterLists().map((item) => [...item.matchAll(/\b([0-9A-F]{2,5})(?:-([0-9A-F]{2,5}))?\b(?=[,.]|$)/gm)].map(([, from = '', to = from]) => [parseInt(from, 16), parseInt(to, 16)] as const));
    assert.deepEqual(lists.map((l) => l.length), [20, 5, 0, 4]);
    const listed = (c: number): number => [lists[0], lists[1], lists[3]].findIndex((l) => l?.some(([from, to]) => c >= from && c <= to));
    // Every character of the blocks with marks and letters like these, both sides of each end, and some of all the rest.
    const all = new Set([[0x80, 0x700], [0x2000, 0x3200], [0xfe00, 0x10000]].flatMap(([from = 0, to = 0]) => Array.from({ length: to - from }, (_, i) => from + i)));
    for (const [from, to] of lists.flat()) for (const c of [from - 1, from, to, to + 1]) all.add(c);
    for (let c = 0x700; c < 0x20000; c += 61) all.add(c);
    for (const c of all) {
        const char = String.fromCodePoint(c);
        if (/[\s\ufeff]/.test(char) && c !== 0xfeff) continue; // white space ends the word
        const two = said(`${A}${char}${char}`) === 'alice/' || said(`${A}${char}!`) === 'alice/';
        const found = two ? (said(`${A}${'!'.repeat(62)}${char.repeat(65)}`) === 'alice/' ? 2 : 0) : said(`${P}\u3042${char}`) === 'alice/42' ? 1 : -1;
        if (found !== listed(c)) assert.equal(found, listed(c), `U+${c.toString(16)}`);
    }
});

test('a mark never ends a host, and never makes an answer out of nothing', () => {
    for (const t of ['https://demo.example\u3002', 'https://demo.example\u3002other.example/@alice', 'https://demo\u3002example/@alice', 'https://demo.example\u3002/@alice', 'https://\u3002demo.example/@alice', 'https://demo.example/about\u3002', 'https://demo.example/\u8a18\u4e8b', 'https://other.example/x\u3002', 'https://go.demo.example/AbC123\u3002']) assert.equal(said(t), 'bad_address', t);
    for (const t of [`${P}\u3002demo.example/@bob`, `${P}\u3002https://other.example/`, `${P}\u3002https:&#47;&#47;other.example`, `\u300c${A}\u300d\u300c${P}\u300d`]) assert.equal(said(t), 'several_targets', t);
    assert.equal(said('_see https://demo.example/@alice_\u3002'), 'several_targets', 'the marks of emphasis are read as before');
});

test('Markdown that shows its own address holds one link', () => {
    for (const t of [`[${P}](${P})`, `see [${P}](${P}).`, `**[${P}](${P})**`, `([${P}](${P}))`, `[${P}](${P})\u3002`, `\u898b\u3066[${P}](${P})\uff09`, `[${P}](${P})?`, `[${P}\u3002](${P}\u3002)`]) assert.equal(said(t), 'alice/42', t);
    assert.equal(said(`[${A}](${A})`), 'alice/');
    for (const t of [`[${P}?u=${A}](${P}?u=${A})`, `[${P}\u3002${A}](${P}\u3002${A})`, `[${P}#demo.example/@bob](${P}#demo.example/@bob)`, `[${P}/www.demo.example:/@bob](${P}/www.demo.example:/@bob)`, `[${P}](${P}?u=https:&#47;&#47;other.example)`]) assert.equal(said(t), 'several_targets', t);
    assert.equal(said(`[${P}\u3002/x](${P}\u3002/x)`), 'bad_address');
    // Shown as Markdown, what stands behind the bracket goes on with the address.
    for (const link of [P, A]) for (const more of ['2', 'e', '/42', '?s=20', '#top', '&n=7', '_', '-', '@', '...', '..', '\u2026', '\u3092', '\u3002\u3042', '\uff12', '\ud83d\ude02', '(x)']) assert.equal(said(`[${link}](${link})${more}`), 'bad_address', more);
    for (const t of [`[${A}](${P})`, `[${P}](${A})`, `[${P}](${P}2)`, `[${P}2](${P})`, `[${P}](${P}?s=20)`, `[${P}](${P}`, `${P}](${P})`, `see:${P}](${P})`, `[${P}](${P})${A}`, `[${P}](${P})demo.example/@bob`, `${A}[${P}](${P})`, `[https://demo.example/@Alice](${A}2)`, `[${P}][${P}]`]) assert.equal(said(t), 'several_targets', t);
    assert.equal(said('[https://other.example/x](https://other.example/x)'), 'not_a_network');
});

test('limits: a long text', () => {
    assert.equal(said(P + ' '.repeat(16384 - P.length)), 'alice/42');
    assert.equal(said(P + ' '.repeat(16385 - P.length)), 'no_link');
    for (const x of [undefined, null, 1, {}, '\ud800']) assert.deepEqual(resolveText(defs, x as string), { result: 'no_link' });
});

test('random: a text gives the target of its only item, or none', () => {
    let seed = 24122026;
    const below = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
    const pick = <T>(from: readonly T[]): T => from[below(from.length)]!;
    const links = ['demo.example/@alice', 'demo.example/@alice', 'www.demo.example/@Alice?s=20', 'demo.example/@bob', 'demo.example/@alice/42', 'demo.example/@bob/42?t=1&s=2', 'demo.example/view?u=alice&n=42', 'demo.example/g/ab:alice', 'demo.example/r/1234567890/42', 'go.demo.example/AbC123', 'demo.example/about', 'other.example/@alice'];
    const written: ((link: string) => string)[] = [(l) => `https://${l}`, (l) => `https://${l}`, (l) => `https://${l}`, (l) => `HTTPS://${l}`, (l) => l, (l) => `http://${l}`, (l) => `//${l}`, (l) => encodeURIComponent(`https://${l}`), (l) => `https://other.example/?u=https://${l}`];
    const glue = [' ', ' ', '\n', ' - ', ' \u2014 ', ', ', ',', '. ', '.', ';', ':', '|', '(', ')', ') ', '](', '[', '"', "'", '\u00ab', '\u00bb', '\u2026', '...', '\u2022', '\ud83d\udc4d', '#', '&', '?u=', '=', '/', '*', '* ', '<', '>', '\u200b', '\u3002', '\u300d', '\u201d', '\u2014', '\u3092', '\ud83d\ude02 ', '\u2069', '@', '%20', '!', '\\'];
    const words = ['', '', 'see', 'the post of alice', 'demo.example', 'and/or', '24.12.2026', 'https', 'snake_case'];
    const marks = ['', '', '', '_', '~', '*', '__', '**'];
    let given = 0;
    for (let i = 0; i < 20000; i++) {
        const held: string[] = [];
        const some = (): string => pick(glue) + (below(3) === 0 ? pick(glue) : '');
        let t = pick(['', '', '-', '#', '\u2014', '\u201c', '\u2022', '(']);
        for (let n = 1 + below(3); n > 0; n--) {
            const link = pick(links);
            const mark = pick(marks);
            held.push(link);
            // A mark opens in front of the link, or of a word before it, and closes behind the link.
            t += `${mark}${pick(['', '', 'see ', 'see: '])}${link.startsWith('other') ? `https://${link}` : pick(written)(link)}${mark}${some()}`; // a host nobody knows is a link only with its https
            const word = pick(words);
            if (word !== '') t += word + some();
        }
        // "https." or "2026." in front of a link without its https makes the name of another host.
        if (/(?:https|case|2026|example|alice|see)\.(?:www\.|go\.)?demo\.example/i.test(t)) continue;
        const r = resolveText(defs, t);
        if (r.result !== 'target') continue;
        given++;
        for (const link of held) {
            const alone = resolve(defs, `https://${link}`);
            assert.ok(alone.result === 'target' && alone.target.kind === r.target.kind && alone.target.profile === r.target.profile && alone.target.post === r.target.post, `${JSON.stringify(t)} gives ${r.target.profile}/${r.target.post ?? ''}, and holds ${link}`);
        }
    }
    assert.ok(given > 500, String(given));
});

test('at most 64 closing characters; a back-tick ends a word; a reading that is refused leaves a doubt', () => {
    assert.equal(said(`${P}${'!'.repeat(64)}`), 'alice/42');
    assert.equal(said(`${P}${'!'.repeat(65)}`), 'bad_address');
    assert.equal(said(`\`${P}\``), 'alice/42');
    const d = load(demo({ vars: { user: { chars: 'a-z.', min: 2, max: 10, case: 'exact' } }, targets: [{ kind: 'profile', path: ['{user}'], profile: '{user}', claimed: [] }], refuse: [{ path: ['about'], reason: 'not_an_item' }], permalink: { profile: 'https://demo.example/{user}' } }));
    assert.equal(resolveText(d, 'see https://demo.example/about.').result, 'several_targets');
});
