/**
 * What a change does to targets that votes may already name. Votes are
 * compared byte for byte and can never be merged, so an address that gave
 * one target must not silently give another.
 */
import { hex } from './register.ts';
import { jsonOf, networkIds, type Tree } from './tree.ts';
import { loadDefinitions, resolve, type Definitions, type Page } from '../../resolver-ts/src/index.ts';
import { pageOf, type Definition, type Expected, type PageText, type Register, type Vectors } from './vectors.ts';

const STATES = ['proposed', 'reserved', 'active', 'frozen'];
const json = <T>(tree: Tree, path: string): T | null => (tree.files.has(path) ? (jsonOf(tree, path) as T) : null);

const meaning = (t: Pick<Expected, 'kind' | 'profile'> & { claimed: readonly string[]; post?: string | null }): string => JSON.stringify([t.kind, t.profile, t.post ?? null, [...t.claimed].sort()]);

/** A case as a message and an entry of `breaking` name it: its group, its address or script, and its page if it has one. */
const named = (group: string, name: string, page?: PageText): string => `${group} ${name}${page === undefined ? '' : ` with the page ${JSON.stringify(page)}`}`;

/** Every case that fixes a meaning → how it is named, and the meaning. */
function meanings(v: Vectors): Map<string, { name: string; means: string }> {
    const out = new Map<string, { name: string; means: string }>();
    const targets = new Map(v.target.map((t) => [t.address, meaning(t)]));
    // One key for target and same: a case may move from one to the other.
    for (const [address, means] of targets) out.set(`address ${address}`, { name: named('target', address), means });
    for (const s of v.same) for (const a of s.variants) out.set(`address ${a}`, { name: named('same', a), means: targets.get(s.address) ?? '?' });
    for (const c of v.page_id ?? []) if (c.target !== null) out.set(named('page_id', c.address, c.page), { name: named('page_id', c.address, c.page), means: meaning(c.target) });
    for (const c of v.chain ?? []) out.set(`chain ${c.direction} ${c.address}`, { name: named('chain', c.address), means: `${c.direction} ${c.script}` });
    for (const o of v.old ?? []) out.set(`old ${o.script}`, { name: named('old', o.script), means: JSON.stringify([o.direction, o.kind, o.profile, o.post ?? null]) });
    return out;
}

const NONE = 'no target';
interface Asked { name: string; address: string; page: PageText | undefined; /** What the case says of it; null when it says nothing. */ said: string | null }

/** Every address of the cases, once, under the first group that has it. */
function addresses(v: Vectors): Asked[] {
    const asked = new Map<string, Asked>();
    const ask = (group: string, address: string, said: string | null, page?: PageText): void => {
        const key = named('', address, page);
        if (!asked.has(key)) asked.set(key, { name: named(group, address, page), address, page, said });
    };
    const targets = new Map(v.target.map((t) => [t.address, t]));
    for (const t of v.target) ask('target', t.address, meaning(t));
    for (const s of v.same) {
        const target = targets.get(s.address);
        for (const a of s.variants) ask('same', a, target === undefined ? null : meaning({ ...target, claimed: s.claimed }));
    }
    for (const c of v.page_id ?? []) {
        ask('page_id', c.address, c.target === null ? NONE : meaning(c.target), c.page);
        ask('page_id', c.address, NONE);
    }
    for (const n of v.none) ask('none', n.address, NONE);
    for (const group of ['forgery', 'short_link'] as const) for (const a of v[group]) ask(group, a, NONE);
    for (const pair of v.not_the_same ?? []) for (const a of pair) ask('not_the_same', a, null);
    for (const pair of v.claimed?.pairs ?? []) for (const a of pair) ask('claimed', a, null);
    for (const e of v.claimed?.entries ?? []) ask('claimed', e.address, null);
    for (const t of v.target) ask('target', t.permalink, null);
    return [...asked.values()];
}

function answer(definitions: Definitions, { address, page }: Asked): string {
    const r = resolve(definitions, address, page === undefined ? undefined : pageOf(page) as Page);
    return r.result === 'target' ? meaning(r.target) : NONE;
}

/** What a change does to one network in use. */
function networkChanges(id: string, base: Tree, now: Tree, notes: string[]): string[] {
    const [file, vectors] = [`networks/${id}/network.json`, `networks/${id}/vectors.json`];
    const [before, cases] = [json<Definition>(base, file), json<Vectors>(base, vectors)];
    // No vote exists on a network that is only proposed or reserved.
    if (before === null || cases === null || (before.status !== 'active' && before.status !== 'frozen')) return [];
    const [after, kept] = [json<Definition>(now, file), json<Vectors>(now, vectors)];
    if (after === null || kept === null) return [`networks/${id}: a network in use cannot be removed; set its status to "frozen"`];

    const problems: string[] = [];
    if (STATES.indexOf(after.status) < STATES.indexOf(before.status)) problems.push(`${file}: status goes back from ${before.status} to ${after.status}`);
    // An explanation is used once: those that were there before explain nothing new.
    const old = new Set((cases.breaking ?? []).map((b) => JSON.stringify(b)));
    const fresh = (kept.breaking ?? []).filter((b) => !old.has(JSON.stringify(b)));
    const explained = new Set(fresh.map((b) => named(b.group, b.case, b.page)));
    const used = new Set<string>();
    const changed = (name: string, problem: string): void => {
        if (explained.has(name)) used.add(name);
        else problems.push(problem);
    };

    // Ask both definitions every address of the earlier cases, then those that are new. The cases of now cannot hide
    // anything here: a check that was loosened gives a target where there was none, also when its case was taken out.
    const load = (tree: Tree) => loadDefinitions([tree.files.get(file)]);
    const [was, is] = [load(base), load(now)];
    // Rules that became stricter may refuse the definition of before: then its cases say what it gave.
    const refused = was.errors[0]?.message;
    if (refused !== undefined) notes.push(`${file}: as it was before this change, it does not load any more (${refused}): compared with what its cases said`);
    const earlier = addresses(cases);
    const known = new Set(earlier.map((a) => named('', a.address, a.page)));
    const added = refused === undefined ? addresses(kept).filter((a) => !known.has(named('', a.address, a.page))) : [];
    const started: string[] = [];
    if (is.errors.length === 0) for (const a of [...earlier, ...added]) {
        const [gave, gives] = [refused === undefined ? answer(was.definitions, a) : a.said, answer(is.definitions, a)];
        if (gave === null || gave === gives) continue;
        // What a network learns to read has a new case, and no vote until now.
        if (gave === NONE && added.includes(a)) started.push(a.address);
        else changed(a.name, `networks/${id}: ${a.name}: gave ${gave}, now gives ${gives}; votes may be on it. Keep the answer, or explain it in "breaking"`);
    }
    if (started.length > 0) notes.push(`networks/${id}: gave no target, now a vote is possible: ${started.join(' ')}`);
    const found = meanings(kept);
    for (const [key, { name, means }] of meanings(cases)) {
        const means2 = found.get(key)?.means;
        if (means2 !== means) changed(name, `${vectors}: ${key}: the case was ${means2 === undefined ? 'removed' : `changed from ${means} to ${means2}`}; votes may already name this target. Keep it, or explain it in "breaking"`);
    }
    for (const b of fresh) if (used.has(named(b.group, b.case, b.page))) notes.push(`${vectors}: changed on purpose: ${named(b.group, b.case, b.page)}: ${b.why}`);
    for (const name of explained) if (!used.has(name)) problems.push(`${vectors}: breaking: ${name}: explains nothing: the answer to this case did not change`);
    return problems;
}

/** The problems of going from `base` to `now`. What is explained is added to `notes`, for the reviewers. */
export function checkChanges(base: Tree, now: Tree, notes: string[] = []): string[] {
    const ids = networkIds(base);
    if (ids.length === 0) return ['the state before this change has no networks/ to compare with'];
    try {
        for (const path of [...ids.flatMap((id) => [`networks/${id}/network.json`, `networks/${id}/vectors.json`]), 'register.json']) json(base, path);
    } catch (e) {
        throw new Error(`before this change: ${(e as Error).message}`);
    }
    const problems = ids.flatMap((id) => networkChanges(id, base, now, notes));
    const entries = json<Register>(now, 'register.json')?.networks ?? [];
    for (const n of json<Register>(base, 'register.json')?.networks ?? []) {
        if (n.number === null) continue;
        const same = entries.find((x) => x.number === n.number);
        if (same?.id !== n.id || same.name !== n.name) problems.push(`register.json: ${hex(n.number)} belongs to ${n.name} and can never be given to another network`);
        else if (STATES.indexOf(same.state) < STATES.indexOf(n.state)) problems.push(`register.json: ${hex(n.number)} goes back from ${n.state} to ${same.state}`);
    }
    return problems;
}
