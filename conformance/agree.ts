/**
 * npm run agree [-- --count <questions> --seed <number>]
 *   Asks the TypeScript and the Rust resolver the same questions and compares
 *   every answer: the cases of networks/, entities/ and this folder, each
 *   limit, every character behind a link, and random questions and definitions
 *   from a seed. Needs cargo.
 */
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { checkTree } from '../tools/lib/check-tree.ts';
import { typescript, type Answer, type Question } from '../tools/lib/engine.ts';
import { jsonOf, networkIds, readTree } from '../tools/lib/tree.ts';
import type { Definition, Vectors } from '../tools/lib/vectors.ts';
import { badDefinitions, goodDefinitions, inShort } from './definitions.ts';
import { changedDefinition, doubledName, entityQuestions, questions, random, type EntityCases } from './random.ts';
import { rust } from './rust.ts';

const { values } = parseArgs({ options: { count: { type: 'string', default: '20000' }, seed: { type: 'string', default: '1' } } });
const [count, seed] = [Number(values.count), Number(values.seed)];
if (![count, seed].every((n) => Number.isSafeInteger(n) && n > 0)) throw new Error('--count and --seed are whole numbers from 1');

const other = rust();
const tree = readTree(new URL('../', import.meta.url));
const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const problems: string[] = [];
const show = (x: unknown): string => JSON.stringify(x);
const seen = new Map<string, number>();

/** Both resolvers load the same definitions and answer the same questions. */
async function compare(what: string, definitions: readonly string[], asked: readonly Question[], outside: readonly string[] = []): Promise<readonly Answer[]> {
    const [ts, rs] = await Promise.all([typescript, other].map((e) => e.answer(definitions, asked, outside)));
    if (ts === undefined || rs === undefined) throw new Error('no answer');
    // Two mistakes in one definition may be found in another order: only that it is refused is compared here.
    const left = (a: typeof ts): number[] => a.refused.map((r) => r.index);
    if (!isDeepStrictEqual(left(ts), left(rs))) problems.push(`${what}: refused: TypeScript ${show(ts.refused)}, Rust ${show(rs.refused)}: ${show([...definitions, ...outside])}`);
    if (!isDeepStrictEqual(JSON.parse(show(ts.networks)), rs.networks)) problems.push(`${what}: networks: TypeScript ${show(ts.networks)}, Rust ${show(rs.networks)}`);
    if (rs.answers.length !== asked.length) problems.push(`${what}: Rust gave ${rs.answers.length} answers to ${asked.length} questions`);
    for (const [i, q] of asked.entries()) {
        const [a, b] = [ts.answers[i] ?? null, rs.answers[i] ?? null];
        const kind = `${q.ask} ${typeof a === 'object' && a !== null && 'result' in a ? a.result : a === null ? 'none' : 'some'}`;
        seen.set(kind, (seen.get(kind) ?? 0) + 1);
        if (!isDeepStrictEqual(a, b)) problems.push(`${what}: ${show(q)}: TypeScript ${show(a)}, Rust ${show(b)}`);
    }
    return ts.answers;
}

// The cases of the repository, each with the answer it must have.
const checked = await checkTree(tree, [typescript, other]);
problems.push(...checked.problems);
console.log(`networks/: ${checked.cases} questions to each`);

const demo = read('./demo.json') as Definition;
for (const { why, at, definition } of badDefinitions()) {
    const found = [];
    for (const engine of [typescript, other]) {
        const { refused } = await engine.answer([show(definition)], []);
        found.push(refused);
        if (refused.length !== 1 || !`${refused[0]?.at}.`.startsWith(`${at}.`)) problems.push(`bad-definitions.json: ${why}: must be refused at ${at} (${engine.name}: ${show(refused)})`);
    }
    if (!isDeepStrictEqual(found[0], found[1])) problems.push(`bad-definitions.json: ${why}: TypeScript ${show(found[0])}, Rust ${show(found[1])}`);
}
console.log(`bad-definitions.json: ${badDefinitions().length} definitions`);

/** Both refuse the text, or neither does, for the same place; a name that stands twice in the same words. */
async function compareRefusal(what: string, source: string, expected?: string): Promise<void> {
    const [a, b] = await Promise.all([typescript, other].map(async (e) => (await e.answer([source], [])).refused));
    if (!isDeepStrictEqual(a, b) || (expected !== undefined && a?.[0]?.at !== expected)) problems.push(`${what}: TypeScript ${show(a)}, Rust ${show(b)}${expected === undefined ? '' : `, not ${show(expected)}`}: ${source}`);
}
// Without the cases that are bytes: here a source is a text.
const meanings = (read('./one-meaning.json') as { cases: { what: string; text?: string }[] }).cases.flatMap(({ what, text }) => (text === undefined ? [] : [{ what, text }]));
for (const { what, text } of meanings) await compareRefusal(`one-meaning.json: ${what}`, text);
console.log(`one-meaning.json: ${meanings.length} texts`);

const good = goodDefinitions();
for (const { why, definition, cases } of good) {
    const answers = await compare(`good-definitions.json: ${why}`, [show(definition)], cases.map((c) => c.question));
    for (const [i, c] of cases.entries()) if (inShort(answers[i]) !== c.answer) problems.push(`good-definitions.json: ${why}: ${show(c.question)}: ${show(answers[i])}`);
}
console.log(`good-definitions.json: ${good.length} definitions`);

const networks = networkIds(tree).map((id) => ({ definition: jsonOf(tree, `networks/${id}/network.json`) as Definition, vectors: jsonOf(tree, `networks/${id}/vectors.json`) as Vectors }));
const all = [...networks.map((n) => show(n.definition)), show(demo)];
const outside = [show(demo).replaceAll('demo.example', 'outside.example').replace('"id":"demo"', '"id":"outside"').replace('"name":"demo","byte":240', '"name":"outside","byte":241').replace('"active"', '"reserved"')];
const corpus = read('./corpus.json') as { questions: Question[]; addresses: string[] };
await compare('corpus.json', all, [...corpus.questions, ...corpus.addresses.flatMap((text): Question[] => [{ ask: 'resolve', text }, { ask: 'resolveText', text }, { ask: 'resolveText', text: `see ${text}.` }])], outside);

const { texts } = read('./texts.json') as { texts: Record<string, [string, string][]> };
await compare('texts.json', all, Object.values(texts).flat().map(([text]) => ({ ask: 'resolveText', text })));

const entities = read('../entities/vectors.json') as EntityCases;
const [entityAddresses, keys] = [[...entities.key, ...entities.none].map((c) => c.address).concat(entities.forgery), [...entities.id, ...entities.bad_key].map((c) => c.key)];
await compare('entities/vectors.json', all, [...entityAddresses.map((text): Question => ({ ask: 'entityKey', text })), ...keys.flatMap((key): Question[] => [{ ask: 'checkKey', key }, { ask: 'entityTarget', key }])]);

// Each limit gives a target, and one more gives none.
const isTarget = (a: Answer | undefined): boolean => typeof a === 'object' && a !== null && 'result' in a && a.result === 'target';
const onPage = (post: number, view: string): Question => ({ ask: 'resolve', text: `https://demo.example/n/alice/${post}`, page: { address: 'https://demo.example/n/alice', attributes: { 'data-post': `alice/${post}`, 'data-view': Buffer.from(view).toString('base64url') } } });
const message = '{"c":-1001234567,"p":42';
const link = ' https://demo.example/@alice';
const limits: [what: string, limit: number, question: (n: number) => Question][] = [
    ['an address', 2048, (n) => ({ ask: 'resolve', text: 'https://demo.example/@alice?'.padEnd(n, 'a') })],
    // In UTF-16 units: a character may count for two.
    ['a text', 16384, (n) => ({ ask: 'resolveText', text: '\u{1f44d}'.repeat((n - link.length) >> 1) + 'a'.repeat(n % 2) + link })],
    ['an attribute (4096 characters, 3072 bytes)', 3072, (n) => onPage(42, `${`${message},"x":"`.padEnd(n - 2, 'a')}"}`)],
    ['the fields of an attribute', 32, (n) => onPage(42, `${message}${Array.from({ length: n - 2 }, (_, i) => `,"f${i}":0`).join('')}}`)],
    ['a number in an attribute', 2 ** 53 - 1, (n) => onPage(n, `{"c":-1001234567,"p":${n}}`)],
];
for (const [what, limit, question] of limits) {
    const [at, over] = await compare(what, all, [question(limit), question(limit + 1)]);
    if (!isTarget(at) || isTarget(over)) problems.push(`${what}: ${limit} gives ${show(at)}, one more ${show(over)}`);
}

// Every character that is not ASCII, behind a name that could go on and behind a number that could not.
const others = Array.from({ length: 0x20000 - 0x80 }, (_, i) => i + 0x80).filter((c) => c < 0xd800 || c > 0xdfff).map((c) => String.fromCodePoint(c));
for (const address of ['https://x.com/alice', 'https://x.com/alice/status/42']) for (const more of ['', 'x', '\u3042']) await compare('a character behind a link', all, others.map((c) => ({ ask: 'resolveText', text: address + c + more })));

const from = random(seed);
const demoLinks = corpus.addresses.filter((a) => a.includes('demo.example'));
const links = [...demoLinks, ...demoLinks.map((a) => a.replaceAll('demo.example', 'outside.example'))];
const answers = await compare('the demo links', all, links.map((text) => ({ ask: 'resolve', text })), outside);
const targets = answers.flatMap((a) => (typeof a === 'object' && a !== null && 'target' in a ? [a.target] : []));
for (const { why, definition, cases } of good) await compare(`seed ${seed}, ${why}`, [show(definition)], questions(from, Math.ceil(count / 50), networks, cases.flatMap(({ question: q }) => ('text' in q ? Array<string>(9).fill(q.text) : []))));
for (let left = count; left > 0; left -= 50000) await compare(`seed ${seed}`, all, questions(from, Math.min(left, 50000), networks, links, targets), outside);
for (let left = count; left > 0; left -= 50000) await compare(`seed ${seed}, entities`, all, entityQuestions(from, Math.min(left, 50000), entityAddresses, keys), outside);
let loaded = 0;
const definitions = Math.ceil(count / 100);
// Each one alone: together, two that load would claim the same host.
for (let i = 0; i < definitions; i++) {
    const made = changedDefinition(from, from.below(3) === 0 ? networks[from.below(networks.length)]!.definition : demo);
    const loads = (await typescript.answer([made], [])).refused.length === 0;
    if (loads) loaded++;
    await compare(`seed ${seed}, a changed definition`, [made], loads ? questions(from, 50, networks, demoLinks) : []);
}
const doubled = Math.ceil(count / 1000);
for (let i = 0; i < doubled; i++) {
    const { source, message } = doubledName(from, from.below(3) === 0 ? networks[from.below(networks.length)]!.definition : demo);
    await compareRefusal(`seed ${seed}, a name twice`, source, message);
}
console.log(`random: ${count} questions on networks and as many on entities, ${definitions} changed definitions (${loaded} of them load), ${doubled} with a name twice, seed ${seed}`);
console.log([...seen].sort().map(([k, n]) => `  ${k}: ${n}`).join('\n'));

for (const p of problems.slice(0, 20)) console.error(`  ${p}`);
console.log(problems.length === 0 ? 'The two resolvers agree.' : `${problems.length} differences or problems.`);
process.exitCode = problems.length === 0 ? 0 : 1;
