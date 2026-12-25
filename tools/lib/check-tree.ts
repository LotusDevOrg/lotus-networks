/** Every rule about the content of networks/ and the register, and about a definition kept elsewhere. */
import { tables } from '../../resolver-ts/src/definitions.ts';
import { loadDefinitions } from '../../resolver-ts/src/index.ts';
import { readJson } from '../../resolver-ts/src/json.ts';
import { canMeet } from '../../resolver-ts/src/template.ts';
import { casesOf, chainCases, droppedParts, groupProblems, type Case } from './cases.ts';
import { typescript, type Engine } from './engine.ts';
import { letterNotes, nameNotes, outsideProblems, registerPage, registerProblems, registerText, siteProblems, syncRegister, updatedRegister } from './register.ts';
import { schemaProblems } from './schemas.ts';
import { jsonOf, networkIds, type Tree } from './tree.ts';
import type { Definition, Register, Vectors } from './vectors.ts';

export interface Report {
    readonly problems: string[];
    /** What the reviewers must look at; no reason to refuse by itself. */
    readonly warnings: string[];
    /** Questions asked to each resolver. */
    readonly cases: number;
}

/** One JSON file; null, with a problem, when it cannot be used. */
function read<T>(text: string, path: string, schema: Parameters<typeof schemaProblems>[0], problems: string[]): T | null {
    let value: unknown;
    try {
        value = readJson(text);
    } catch (e) {
        problems.push(`${path}: ${(e as Error).message}`);
        return null;
    }
    const found = schemaProblems(schema, value);
    problems.push(...found.map((p) => `${path}: ${p}`));
    return found.length === 0 ? (value as T) : null;
}

/** Add what is not told yet: a file that is no JSON is refused here and by the loader, in the same words. */
const tell = (problems: string[], more: readonly string[]): void => { for (const p of more) if (!problems.includes(p)) problems.push(p); };

/** What "npm run register" writes. Throws when register.json has a mistake: writing it again would hide it. */
export function newRegister(tree: Tree): ReturnType<typeof updatedRegister> {
    const problems: string[] = [];
    read<Register>(tree.files.get('register.json') ?? '', 'register.json', 'register', problems);
    if (problems.length > 0) throw new Error(problems.join('\n'));
    return updatedRegister(tree);
}

/** The test cases of one network, each named with the path of its file. */
function allCases(definition: Definition, vectors: Vectors, text: string, path: string, problems: string[]): Case[] {
    const { definitions } = loadDefinitions([text]);
    const chain = chainCases(definition, vectors, definitions);
    problems.push(...[...groupProblems(definition, vectors, definitions), ...chain.problems].map((p) => `${path}: ${p}`));
    return [...casesOf(definition, vectors), ...chain.cases].map((c) => ({ ...c, what: `${path}: ${c.what}` }));
}

async function ask(engines: readonly Engine[], texts: readonly string[], cases: readonly Case[], problems: string[]): Promise<void> {
    for (const engine of engines) {
        const { answers } = await engine.answer(texts, cases.map((c) => c.question));
        if (answers.length !== cases.length) problems.push(`the ${engine.name} resolver answered ${answers.length} of ${cases.length} questions`);
        for (const [i, c] of cases.entries()) {
            const wrong = c.wrong(answers[i] ?? null);
            if (wrong !== null) problems.push(`${c.what}: ${wrong} (${engine.name})`);
        }
    }
}

const dropNotes = (d: Definition): string[] => [
    ...pageNotes(d),
    ...droppedParts(d).map(({ entry, part }) => `targets.${entry}: ${part} is not in the target: addresses that differ only there are one target`),
    ...d.targets.flatMap((t, i) => (t.more === true ? [`targets.${i}: "more": whatever follows ${t.path.join('/')} is ignored, also a number`] : [])),
];

/** Entries that both take their id from the page, for one address: with both ids on the element there is no target. */
function pageNotes(d: Definition): string[] {
    const { definitions } = loadDefinitions([d]);
    // The loader keeps the entries with a page in their order, behind the others.
    const shapes = (tables(definitions).byId.get(d.id)?.targets ?? []).filter((t) => t.page !== null).map((t) => t.shape);
    const places = [...d.targets.entries()].filter(([, t]) => t.page_id !== undefined).map(([i]) => i);
    return shapes.flatMap((a, i) => shapes.slice(i + 1).flatMap((b, n) => {
        const values = new Map(b.query);
        const meet = [...a.hosts].some((h) => b.hosts.has(h)) && a.path.length === b.path.length && a.path.every((p, k) => canMeet(p, b.path[k] ?? []))
            && a.query.length === b.query.length && a.query.every(([name, t]) => canMeet(t, values.get(name) ?? []));
        return meet ? [`targets.${places[i]} and targets.${places[i + 1 + n]}: both need the page, and one address can match both: an element that gives both ids gives a target only when they agree. Show it in "page_id", or tell the addresses apart`] : [];
    }));
}

/** Check this repository. */
export async function checkTree(tree: Tree, engines: readonly Engine[] = [typescript]): Promise<Report> {
    const problems: string[] = [];
    const networks: { definition: Definition; vectors: Vectors; text: string }[] = [];
    const texts: { path: string; text: string }[] = [];
    for (const id of networkIds(tree)) {
        const [path, cases] = [`networks/${id}/network.json`, `networks/${id}/vectors.json`];
        for (const f of tree.files.keys()) if (f.startsWith(`networks/${id}/`) && f !== path && f !== cases) problems.push(`${f}: unexpected file: a network is network.json and vectors.json`);
        const [text, vectorsText] = [tree.files.get(path), tree.files.get(cases)];
        if (text === undefined) problems.push(`networks/${id}: network.json is missing`);
        else texts.push({ path, text });
        if (vectorsText === undefined) problems.push(`networks/${id}: vectors.json is missing`);
        if (text === undefined || vectorsText === undefined) continue;
        const definition = read<Definition>(text, path, 'network', problems);
        const vectors = read<Vectors>(vectorsText, cases, 'vectors', problems);
        if (definition !== null && definition.id !== id) problems.push(`${path}: id must be "${id}", the name of its folder`);
        if (vectors !== null && vectors.network !== id) problems.push(`${cases}: network must be "${id}", the name of its folder`);
        if (definition?.id === id && vectors?.network === id) networks.push({ definition, vectors, text });
    }

    // All definitions together: hosts, ids and numbers must not collide.
    const { definitions, errors } = loadDefinitions(texts.map((t) => t.text));
    tell(problems, errors.map((e) => `${texts[e.index]?.path ?? '?'}: ${e.message}`));
    const usable = networks.filter(({ definition }) => definitions.networks.some((n) => n.id === definition.id));
    const cases = usable.flatMap(({ definition, vectors, text }) => allCases(definition, vectors, text, `networks/${definition.id}/vectors.json`, problems));
    await ask(engines, usable.map((n) => n.text), cases, problems);

    const registerFile = tree.files.get('register.json') ?? '';
    const register = read<Register>(registerFile, 'register.json', 'register', problems);
    if (register !== null) {
        const all = networks.map((n) => n.definition);
        problems.push(...registerProblems(register, all));
        if (all.length === networkIds(tree).length && registerText(syncRegister(register, all)) !== registerFile) problems.push('register.json: does not match the definitions; run "npm run register"');
        if (tree.files.get('REGISTER.md') !== registerPage(register)) problems.push('REGISTER.md: does not match register.json; run "npm run register"');
    }
    const warnings = networks.flatMap(({ definition }, i) => [...siteProblems(definition, networks.slice(i + 1).map((n) => n.definition)), ...dropNotes(definition), ...letterNotes(definition), ...(register === null ? [] : nameNotes(definition, register, networks.map((n) => n.definition)))].map((p) => `networks/${definition.id}/network.json: ${p}`));
    return { problems, warnings, cases: cases.length };
}

/**
 * Check one definition that is kept outside this repository, with its test
 * cases, against the networks and the register of `known`.
 */
export async function checkFolder(files: { readonly network: string; readonly vectors: string }, known: Tree, engines: readonly Engine[] = [typescript]): Promise<Report> {
    const problems: string[] = [];
    const definition = read<Definition>(files.network, 'network.json', 'network', problems);
    const vectors = read<Vectors>(files.vectors, 'vectors.json', 'vectors', problems);

    const texts = networkIds(known).map((id) => known.files.get(`networks/${id}/network.json`) ?? '');
    const together = loadDefinitions([files.network, ...texts]);
    const own = together.errors.filter((e) => e.index === 0);
    tell(problems, own.map((e) => `network.json: ${e.message}`));
    if (definition !== null) {
        const register = jsonOf(known, 'register.json') as Register;
        problems.push(...outsideProblems(definition, register, networkIds(known).map((id) => jsonOf(known, `networks/${id}/network.json`) as Definition)).map((p) => `network.json: ${p}`));
        if (vectors !== null && vectors.network !== definition.id) problems.push(`vectors.json: network must be "${definition.id}"`);
    }
    if (definition === null || vectors === null || own.length > 0) return { problems, warnings: [], cases: 0 };
    const cases = allCases(definition, vectors, files.network, 'vectors.json', problems);
    await ask(engines, [files.network], cases, problems);
    return { problems, warnings: dropNotes(definition).map((p) => `network.json: ${p}`), cases: cases.length };
}
