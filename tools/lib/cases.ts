/** The questions the test cases of a network ask, and what must come back. */
import { isDeepStrictEqual } from 'node:util';
import { loadDefinitions, resolve, type Definitions, type Resolution, type Target } from '../../resolver-ts/src/index.ts';
import type { Answer, Item, Question } from './engine.ts';
import { only, pageOf, type Definition, type Expected, type Vectors } from './vectors.ts';

export interface Case {
    /** Group and address, for the message. */
    readonly what: string;
    readonly question: Question;
    /** What is wrong with the answer, or null. */
    readonly wrong: (answer: Answer) => string | null;
}

const show = (x: unknown): string => JSON.stringify(x) ?? 'nothing';
const is = (expected: unknown) => (answer: Answer): string | null => (isDeepStrictEqual(answer, expected) ? null : `expected ${show(expected)}, got ${show(answer)}`);
const noTarget = (answer: Answer): string | null => (typeof answer === 'object' && answer !== null && 'result' in answer && answer.result !== 'target' ? null : `expected no target, got ${show(answer)}`);
const resultOf = (answer: Answer): string | null => (typeof answer === 'object' && answer !== null && 'result' in answer ? answer.result : null);
/** No target on an address of the network, and no reason: a refusal must be stated by the case. */
const noReason = (answer: Answer): string | null => noTarget(answer)
    ?? (typeof answer === 'object' && answer !== null && 'reason' in answer ? `is refused: write "reason": "${answer.reason}"` : null)
    ?? (resultOf(answer) === 'no_match' ? null : `must be an address of the network, and it is "${resultOf(answer) ?? ''}": is there a mistake in it? One that is made to deceive goes in "forgery"`);
const item = ({ network, kind, profile, post }: Target): Item => ({ network, kind, profile, post });

/** A target from the chain, whatever it claims. */
const sameItem = (expected: Item | null) => (answer: Answer): string | null => {
    const got = typeof answer === 'object' && answer !== null && 'network' in answer && 'kind' in answer && answer.kind !== 'entity' ? item(answer) : null;
    return is(expected)(got as Answer);
};

export function casesOf(d: Definition, v: Vectors): Case[] {
    const cases: Case[] = [];
    const add = (what: string, question: Question, wrong: Case['wrong']): void => { cases.push({ what, question, wrong }); };
    const full = ({ kind, profile, post, claimed }: Expected): Target => ({ network: d.id, number: d.rank.byte, kind, profile, post: post ?? null, claimed });
    const targets = new Map(v.target.map((t) => [t.address, full(t)]));

    const leadsBack = (t: Expected & { address: string; permalink: string }, target: Target): void => {
        add(`permalink of ${t.address}`, { ask: 'permalink', target: item(target) }, is(t.permalink));
        add(`permalink ${t.permalink}`, { ask: 'resolve', text: t.permalink }, (a) => {
            // The rebuilt address may claim more or less than the one the target came from.
            const back = typeof a === 'object' && a !== null && 'result' in a && a.result === 'target' ? a.target : null;
            return back !== null && isDeepStrictEqual(item(back), item(target)) ? null : `expected ${show(item(target))}, got ${show(a)}`;
        });
    };

    for (const t of v.target) {
        const target = full(t);
        const found = is({ result: 'target', target });
        add(`target ${t.address}`, { ask: 'resolve', text: t.address }, found);
        add(`target ${t.address} among words`, { ask: 'resolveText', text: `See ${t.address}, please.` }, found);
        leadsBack(t, target);
    }
    const lookup = is({ result: 'refused', network: d.id, reason: 'needs_lookup' });
    for (const { address, page: written, target: expected } of v.page_id ?? []) {
        const [what, page] = [`page_id ${address}`, pageOf(written)];
        if (expected === null) {
            add(what, { ask: 'resolve', text: address, page }, lookup);
            continue;
        }
        const target = full(expected);
        add(what, { ask: 'resolve', text: address, page }, is({ result: 'target', target }));
        leadsBack({ ...expected, address }, target);
        // Nothing may come from the link alone, or from half of the element.
        add(`${what} without the page`, { ask: 'resolve', text: address }, lookup);
        for (const attr of Object.keys(page.attributes)) add(`${what} without ${attr}`, { ask: 'resolve', text: address, page: { ...page, attributes: { ...page.attributes, [attr]: null } } }, lookup);
        for (const elsewhere of ['https://other.example/', `https://${d.hosts[0] ?? ''}.other.example/`]) add(`${what} on ${elsewhere}`, { ask: 'resolve', text: address, page: { ...page, address: elsewhere } }, lookup);
        add(`${what} on a page without an address`, { ask: 'resolve', text: address, page: { attributes: page.attributes } }, lookup);
    }
    for (const s of v.same) {
        const target = targets.get(s.address);
        if (target === undefined) continue; // reported by the groups check
        for (const a of [s.address, ...s.variants]) add(`same ${a}`, { ask: 'resolve', text: a }, is({ result: 'target', target: { ...target, claimed: s.claimed } }));
    }
    for (const n of v.none) add(`none ${n.address}`, { ask: 'resolve', text: n.address }, n.reason === undefined ? noReason : is({ result: 'refused', network: d.id, reason: n.reason }));
    for (const a of v.forgery) add(`forgery ${a}`, { ask: 'resolve', text: a }, noTarget);
    for (const a of v.short_link) for (const ask of ['resolve', 'resolveText'] as const) add(`short_link ${a}`, { ask, text: a }, noTarget);
    for (const o of v.old ?? []) {
        const { script, direction, kind, profile, post } = o;
        const vote = { number: d.rank.byte ?? -1, profile, post: post ?? null };
        add(`old ${script}`, { ask: 'readVote', script }, is({ direction, ...vote }));
        add(`old ${script}`, { ask: 'targetOfVote', vote }, sameItem(kind === null ? null : { network: d.id, kind, profile, post: vote.post }));
    }
    return cases;
}

/** The cases that need the target of an address first: read by `definitions`, then asked to every resolver. */
export function chainCases(d: Definition, v: Vectors, definitions: Definitions): { cases: Case[]; problems: string[] } {
    const cases: Case[] = [];
    const problems: string[] = [];
    const read = (address: string): Target | null => { const r = resolve(definitions, address); return r.result === 'target' ? r.target : null; };
    for (const { address, direction, script } of v.chain ?? []) {
        const target = read(address);
        if (target === null) problems.push(`chain ${direction} ${address}: the address gives no target`);
        else cases.push({ what: `chain ${direction} ${address}`, question: { ask: 'voteScript', target, direction }, wrong: is(script) });
    }
    // Every target must come back from its own vote.
    const number = d.rank.byte;
    if (number !== null) for (const { address } of v.target) {
        const target = read(address);
        if (target === null) continue; // reported by casesOf
        const { profile, post } = target;
        cases.push({ what: `the vote on ${address} read back`, question: { ask: 'targetOfVote', vote: { number, profile, post } }, wrong: sameItem(item(target)) });
    }
    return { cases, problems };
}

/** The parts an entry reads from the address and leaves out of its target. With a page_id, a check compares them. */
export function droppedParts(d: Definition): { entry: number; part: string }[] {
    return d.targets.flatMap((t, entry) => Object.keys(d.vars).map((name) => `{${name}}`)
        .filter((part) => t.page_id === undefined && JSON.stringify([t.path, t.query]).includes(part) && !`${t.profile} ${t.post ?? ''}`.includes(part))
        .map((part) => ({ entry, part })));
}

const hostOf = (address: string): string => address.toLowerCase().split(/[/?#]/)[2] ?? '';

/** The first of `all`, and what no chain of groups links to it. */
function unlinked(all: readonly string[], groups: readonly ReadonlySet<string>[]): string[] {
    const linked = new Set(all.slice(0, 1));
    for (let before = 0; before < linked.size;) {
        before = linked.size;
        for (const g of groups) if ([...g].some((x) => linked.has(x))) for (const x of g) linked.add(x);
    }
    return all.filter((x, i) => i === 0 || !linked.has(x));
}

const place = (entry: number, host: string): string => `targets.${entry} on ${host}`;

/**
 * One kind has one way to write a target, whatever address it came from: two
 * hosts or two address shapes with the same parts are one item. Only the site
 * knows whether they are, so the author shows it, in a group of "same".
 */
function sameProblems(d: Definition, v: Vectors, alone: (entry: number) => (address: string) => Resolution): string[] {
    const problems: string[] = [];
    const groups = v.same.map((s) => [s.address, ...s.variants]);
    const plain = [...d.targets.entries()].filter(([, t]) => t.page_id === undefined).map(([i, t]) => ({ i, t, read: alone(i) }));
    for (const kind of new Set(plain.map(({ t }) => t.kind))) {
        const mine = plain.filter(({ t }) => t.kind === kind);
        const read = new Set(mine.flatMap(({ i, t }) => (t.host ?? d.hosts).map((h) => place(i, h))));
        const shown = groups.map((g) => new Set(g.flatMap((a) => mine.filter((m) => m.read(a).result === 'target').map(({ i }) => place(i, hostOf(a))))));
        const [first = '', ...rest] = unlinked([...read], shown);
        if (rest.length > 0) problems.push(`${kind}: no group of "same" shows ${rest.join(', ')} next to ${first}: here, the same name and number are one target on all of them. If the site shows one item, add the addresses to a group of "same"; if it shows another one, or none, list the right hosts in "host", or tell the two apart in the profile`);
    }
    for (const { i, t, read } of plain) if (t.more === true) {
        const longer = (a: string): boolean => (a.split(/[?#]/)[0] ?? '').split('/').slice(3).filter((s) => s !== '').length > t.path.length;
        if (!groups.some((g) => g.some((a) => longer(a) && read(a).result === 'target'))) problems.push(`targets.${i}: reads longer addresses ("more"), and no group of "same" has one: show that what follows changes nothing`);
    }
    return problems;
}

/** The three forgeries every network has. */
function forgeryProblems(d: Definition, v: Vectors, definitions: Definitions): string[] {
    const has = (ok: (address: string) => boolean): boolean => v.forgery.some(ok);
    const own = (address: string): boolean => d.hosts.some((h) => address.includes(h));
    const needed: [boolean, string][] = [
        [has((a) => own(a) && resolve(definitions, a).result === 'not_a_network'), `an address of another site that holds a host of the network, such as https://${d.hosts[0] ?? ''}.other.example/`],
        [has((a) => own(a) && a.includes('@')), 'an address with a user part, such as https://name@host/'],
        [has((a) => own(a) && a.startsWith('http:')), 'an address that starts with http:'],
    ];
    return needed.flatMap(([there, what]) => (there ? [] : [`forgery: needs ${what}`]));
}

/** Each reserved word needs a case that would change without it: else it can be lost, or do nothing, unseen. */
function reservedProblems(d: Definition, v: Vectors, definitions: Definitions): string[] {
    return Object.entries(d.vars).flatMap(([name, part]) => {
        const { not: words = [], ...rest } = part as { not?: string[] };
        const unseen = words.filter((word) => {
            const cases = v.none.filter((n) => n.address.toLowerCase().includes(word.toLowerCase()));
            if (cases.length === 0) return true;
            const left = words.filter((w) => w !== word);
            const { definitions: without } = loadDefinitions([{ ...d, vars: { ...d.vars, [name]: left.length === 0 ? rest : { ...rest, not: left } } }]);
            return cases.every((n) => isDeepStrictEqual(resolve(without, n.address), resolve(definitions, n.address)));
        });
        return unseen.length === 0 ? [] : [`vars.${name}.not: no case of "none" shows what ${unseen.join(', ')} ${unseen.length === 1 ? 'is' : 'are'} for: add the address of ${unseen.length === 1 ? 'that page' : 'each page'}`];
    });
}

/** The rules about groups, pairs and coverage that no single question answers. */
export function groupProblems(d: Definition, v: Vectors, definitions: Definitions): string[] {
    const problems: string[] = [];
    const read = (address: string): Target | null => { const r = resolve(definitions, address); return r.result === 'target' ? r.target : null; };
    const claims = d.targets.some((t) => t.claimed.length > 0);
    const needed: [keyof Vectors, boolean, string][] = [
        ['claimed', claims, 'an entry of targets claims something'],
        ['page_id', d.targets.some((t) => t.page_id !== undefined), 'an entry of targets has a page_id'],
        ['not_the_same', d.targets.some((t) => t.kind !== d.targets[0]?.kind), 'the network has more than one kind'],
        ['chain', d.rank.byte !== null, 'the network has a number'],
        ['old', d.status === 'active' || d.status === 'frozen', 'votes on the network exist'],
    ];
    for (const [group, when, why] of needed) if (when && v[group] === undefined) problems.push(`the group "${group}" is missing (needed because ${why})`);

    const starts = new Set(v.target.map((t) => t.address));
    for (const s of v.same) if (!starts.has(s.address)) problems.push(`same ${s.address}: must be the address of a target case`);

    for (const [a, b] of v.not_the_same ?? []) {
        const [x, y] = [read(a), read(b)];
        for (const [address, t] of [[a, x], [b, y]] as const) if (t === null) problems.push(`not_the_same ${address}: gives no target`);
        if (x !== null && y !== null && isDeepStrictEqual(item(x), item(y))) problems.push(`not_the_same ${a} and ${b}: the same target`);
    }

    // claimed: one item under two names, two targets, both marked
    for (const [a, b] of v.claimed?.pairs ?? []) {
        const [x, y] = [read(a), read(b)];
        const what = `claimed ${a} and ${b}`;
        if (x === null || y === null) problems.push(`${what}: both must give a target`);
        else if (isDeepStrictEqual(item(x), item(y))) problems.push(`${what}: the same target`);
        else if (x.claimed.length === 0 || y.claimed.length === 0) problems.push(`${what}: nothing is claimed`);
        else if (x.kind !== y.kind || (['profile', 'post'] as const).some((p) => x[p] !== y[p] && !x.claimed.includes(p))) problems.push(`${what}: must differ only in what is claimed`);
    }
    // Where a short link leads is not known: only an entry that names such a host may read it.
    const short = new Set(d.refuse.flatMap((r) => (r.reason === 'short_link' ? r.host ?? [] : [])));
    for (const [i, t] of d.targets.entries()) for (const h of t.host === undefined ? short : []) problems.push(`targets.${i}: is also read on ${h}, a host of short links: list its hosts in "host"`);
    const alone = (list: 'targets' | 'refuse', i: number) => {
        const { definitions: one, errors } = loadDefinitions([only(d, list, i)]);
        if (errors.length > 0) throw new Error(`${d.id}: ${list}.${i} alone: ${errors[0]?.message ?? ''}`);
        return (address: string) => resolve(one, address);
    };

    // A part of the address that the target drops: nothing in the definition says that it changes nothing.
    for (const { entry: i, part } of droppedParts(d)) {
        const t = d.targets[i];
        if (t === undefined) continue;
        // The same addresses, read for this part only.
        const { path, query, host } = t;
        const reader = { kind: 'profile', path, ...(query === undefined ? {} : { query }), ...(host === undefined ? {} : { host }), profile: part, claimed: [] };
        const { definitions: one, errors } = loadDefinitions([{ ...only(d, 'targets', i), targets: [reader], permalink: { profile: `https://${d.hosts[0] ?? ''}/${part}` } }]);
        if (errors.length > 0) throw new Error(`${d.id}: targets.${i} read for ${part}: ${errors[0]?.message ?? ''}`);
        const values = (addresses: string[]): Set<string> => new Set(addresses.flatMap((a) => { const r = resolve(one, a); return r.result === 'target' ? r.target.profile : []; }));
        if (!v.same.some((s) => values([s.address, ...s.variants]).size > 1)) problems.push(`targets.${i}: ${part} is read from the address and is not in the target, so addresses that differ only there are one target. If the site shows one item for all of them, show two in one group of "same"; if not, put ${part} in the target`);
    }

    // page_id: every case is about an entry that needs the page; every such entry has a good and a bad element
    const withPage = [...d.targets.keys()].filter((i) => d.targets[i]?.page_id !== undefined);
    const reads = new Set(definitions.networks.flatMap((n) => n.attributes));
    const needing = (v.page_id ?? []).map((c) => {
        const page = pageOf(c.page);
        for (const attr of Object.keys(page.attributes)) if (!reads.has(attr)) problems.push(`page_id ${c.address}: the definition does not read ${attr}`);
        const entries = withPage.filter((i) => { const r = alone('targets', i)(c.address); return r.result === 'refused' && r.reason === 'needs_lookup'; });
        if (withPage.length > 0 && entries.length === 0) problems.push(`page_id ${c.address}: must be an address that needs the page`);
        return { entries, good: c.target !== null };
    });
    if (withPage.length === 0 && v.page_id !== undefined) problems.push('the group "page_id" is there, but no entry needs a page');
    if (v.page_id !== undefined) for (const i of withPage) for (const good of [true, false]) {
        if (!needing.some((c) => c.good === good && c.entries.includes(i))) problems.push(`page_id: no case ${good ? 'with' : 'without'} a target meets entry ${i}`);
    }

    problems.push(...sameProblems(d, v, (i) => alone('targets', i)), ...forgeryProblems(d, v, definitions), ...reservedProblems(d, v, definitions));

    const met = [...v.target.map((t) => t.address), ...v.same.flatMap((s) => s.variants)];
    for (const [i, t] of d.targets.entries()) {
        // One that needs a page is met by the cases of page_id; from the link alone it asks for the page.
        const is = (r: Resolution): boolean => (t.page_id === undefined ? r.result === 'target' : r.result === 'refused' && r.reason === 'needs_lookup');
        const readAlone = alone('targets', i);
        if (t.page_id === undefined && !met.some((a) => is(readAlone(a)))) problems.push(`targets.${i}: no case of "target" or "same" meets it`);
        if (v.claimed === undefined) continue;
        const mine = v.claimed.entries.filter((e) => e.entry === i);
        if (mine.length === 0) problems.push(`claimed: no case for entry ${i}`);
        for (const e of mine) {
            if (!is(readAlone(e.address))) problems.push(`claimed: ${e.address} is not read by entry ${i}`);
            else if (!is(resolve(definitions, e.address))) problems.push(`claimed: ${e.address} is read by entry ${i}, and refused by the definition`);
            if (!isDeepStrictEqual([...e.claimed].sort(), [...t.claimed].sort())) problems.push(`claimed: entry ${i} claims ${t.claimed.join(' and ') || 'nothing'}, the case says ${e.claimed.join(' and ') || 'nothing'}`);
        }
    }
    for (const e of v.claimed?.entries ?? []) if (e.entry >= d.targets.length) problems.push(`claimed: there is no entry ${e.entry}`);
    for (const i of d.refuse.keys()) {
        const readAlone = alone('refuse', i);
        if (!v.none.some((n) => readAlone(n.address).result === 'refused')) problems.push(`refuse.${i}: no case of "none" meets it`);
    }
    return problems;
}
