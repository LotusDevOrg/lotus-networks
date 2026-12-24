import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve, resolveText } from '../src/index.ts';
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
        `http${P.slice(5)}`, 'ftp://other.example/x', `${P}\u2026`, `${P}...`, `${P}\u200b`, 'https://demo.example:443/@bob/42', `x${P}`, `"a"=${P}`, 'demo.example/@bob/42', 'WWW.Demo.example/@bob', '(demo.example/@bob/42)',
    ]) for (const t of [`${other} ${P}`, `${P} ${other}`, `a ${other}\nb ${P} c`]) assert.equal(said(t), 'several_targets', JSON.stringify(t));
    assert.equal(said(`[demo.example/@bob/42](${P})`), 'several_targets');
});

test('a link that is repeated is one target, when every link can be read and gives it', () => {
    for (const t of [`${P} ${P}`, `A title ${P}\n\n${P}`, `[${P}](${P})`, `${P}, ${P}.`, `${P} https://www.demo.example/@Alice/42?s=1 (${P})`]) assert.equal(said(t), t.startsWith('[') ? 'several_targets' : 'alice/42', t);
    // The same post through an address that claims less: the claim stays.
    const view = 'https://demo.example/view?u=alice&n=42';
    for (const t of [`${P} ${view}`, `${view} ${P}`]) { const r = resolveText(defs, t); assert.deepEqual(r.result === 'target' && r.target.claimed, ['profile'], t); }
    // One that cannot be read, or that gives none, spoils it; so does the same refusal twice.
    for (const t of [`${P} ${P}...`, `${P}\u200b ${P}`, `${P} ${P} http${P.slice(5)}`, `${P} ${P} demo.example/@alice/42`, `${P} ${P} https://other.example/`, 'https://go.demo.example/AbC123 https://go.demo.example/AbC123', `${P} `.repeat(33)]) assert.equal(said(t), 'several_targets', JSON.stringify(t).slice(0, 90));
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
        `u=https%3A%2F%2Fdemo.example%2F@alice ${bob}`,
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
        'demo.example/@alice/42', `http${P.slice(5)}`, `x${P}`, `other.example/?u=${P}`, `other.example/${P}`, `${P}...`, `${P}..`, `${P}\u2026`, `${P}\u0439`, `${P}\u3002`, `${P}\u200b`, `${P}\\x`,
    ]) assert.equal(said(t), 'bad_address', JSON.stringify(t));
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
    const glue = [' ', ' ', '\n', ' - ', ' \u2014 ', ', ', ',', '. ', '.', ';', ':', '|', '(', ')', ') ', '](', '[', '"', "'", '\u00ab', '\u00bb', '\u2026', '...', '\u2022', '\ud83d\udc4d', '#', '&', '?u=', '=', '/', '*', '* ', '<', '>', '\u200b', '\u3002', '@', '%20', '!', '\\'];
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
