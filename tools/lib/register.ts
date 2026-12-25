/** register.json: which number is which network; its rules, and REGISTER.md written from it. */
import { OUTSIDE, sameSite } from '../../resolver-ts/src/index.ts';
import { hasLetter, readsLike } from './names.ts';
import { jsonOf, networkIds, type Tree } from './tree.ts';
import type { Definition, Register, RegisterEntry } from './vectors.ts';

export const hex = (number: number): string => `0x${number.toString(16).padStart(2, '0')}`;

const useOf = (register: Register, number: number): string | undefined => register.ranges.find((r) => number >= r.from && number <= r.to)?.use;
const names = (d: Definition): string[] => [...new Set(typeof d.name === 'string' ? [d.name] : Object.values(d.name))];

/** The rules of the register itself, and that the definitions of this repository agree with it. */
export function registerProblems(register: Register, definitions: readonly Definition[]): string[] {
    const problems: string[] = [];
    const say = (text: string): void => { problems.push(`register.json: ${text}`); };
    const numbered = register.networks.flatMap((n) => (n.number === null ? [] : [{ ...n, number: n.number }]));
    const byNumber = new Map(numbered.map((n) => [n.number, n]));
    const taken = new Set<string>();
    let next = 0;
    for (const { from, to } of register.ranges) next = from === next && to >= from ? to + 1 : NaN;
    if (next !== 256) say('ranges must hold the numbers 0 to 255 once each, in order');
    let last = -1;
    for (const n of register.networks) {
        if (n.number === null) {
            if (n.state !== 'proposed') say(`${n.id} is ${n.state} and has no number`);
        } else {
            if (n.number <= last) say(`${hex(n.number)} is not in order after ${hex(last)}`);
            last = n.number;
            const use = useOf(register, n.number);
            if (use === 'tests') say(`${hex(n.number)} is for tests only`);
            if (use === 'in_order' && useOf(register, n.number - 1) === 'in_order' && !byNumber.has(n.number - 1)) say(`${hex(n.number - 1)} is skipped: numbers are assigned in order`);
        }
        if (n.definition !== (n.name_is === undefined)) say(`${n.id}: name_is must be ${n.definition ? 'left out: a network with a definition is a brand' : '"brand" or "word"'}`);
        if (n.same_as !== undefined) {
            if (byNumber.get(n.same_as)?.name !== n.name || n.same_as === n.number) say(`${n.id} is not the same network as ${hex(n.same_as)}`);
        } else for (const what of new Set([n.id, n.name])) {
            if (taken.has(what)) say(`the name ${what} is there twice`);
            taken.add(what);
        }
    }
    for (const d of definitions) {
        const mine = `networks/${d.id}/network.json: `;
        const n = register.networks.find((x) => x.id === d.id && x.same_as === undefined);
        if (n === undefined) problems.push(`${mine}${d.id} is not in register.json; run "npm run register"`);
        else problems.push(...entryProblems(d, n).map((p) => mine + p));
    }
    for (const [i, d] of definitions.entries()) problems.push(...namesTaken(d, register, definitions.slice(0, i), definitions.slice(i + 1)).is.map((p) => `networks/${d.id}/network.json: ${p}`));
    return problems;
}

function entryProblems(d: Definition, n: RegisterEntry): string[] {
    const problems: string[] = [];
    const show = (number: number | null): string => (number === null ? 'null' : hex(number));
    if (d.rank.byte !== n.number) problems.push(`rank.byte is ${show(d.rank.byte)}, the register says ${show(n.number)}${n.number === null ? '' : ` (${n.number})`}`);
    if (d.rank.name !== n.name) problems.push(`rank.name is ${d.rank.name}, the register says ${n.name}`);
    // A definition stays "proposed" while its number is only held.
    if (d.status !== n.state && !(d.status === 'proposed' && n.state === 'reserved')) problems.push(`status is ${d.status}, the register says ${n.state}`);
    if (d.status === 'active' && d.rank.named_from === null) problems.push('status is active, but rank.named_from is null: it is the node release that shows the votes of this network; without one, the status is reserved or proposed');
    return problems;
}

/**
 * An id, a RANK name or a brand name that is, for a reader, the one of
 * another network, with a definition or only in the register; or that holds
 * it. Of the `later` networks, only the hosts count: of two equal names, the
 * second one is told.
 */
function namesTaken(d: Definition, register: Register, others: readonly Definition[], later: readonly Definition[] = []): { is: string[]; holds: string[] } {
    const known = [...others.map((o) => ({ id: o.id, group: 'brand' as const, called: [o.id, o.rank.name, ...names(o), ...o.hosts] })), ...later.map((o) => ({ id: o.id, group: 'brand' as const, called: [...o.hosts] })), ...register.networks.filter((n) => !n.definition).map((n) => ({ id: n.id, group: n.name_is ?? 'brand', called: [n.id, n.name, n.about] }))]
        .filter((n) => n.id !== d.id);
    const [is, holds]: [string[], string[]] = [[], []];
    for (const [field, name] of [...names(d).map((n) => ['name', n] as const), ['id', d.id] as const, ['rank.name', d.rank.name] as const]) {
        const shown = `${field} ${JSON.stringify(name)}`;
        if (!hasLetter(name)) is.push(`${shown} has no letter and no digit`);
        const same = known.find((n) => n.called.some((c) => readsLike(name, c, n.group) === 'is'));
        const inside = known.find((n) => n.called.some((c) => readsLike(name, c, n.group) === 'holds'));
        if (same !== undefined) is.push(`${shown} is the name of ${same.id}`);
        else if (inside !== undefined) holds.push(`${shown} holds the name of ${inside.id}`);
    }
    return { is: is.slice(0, 1), holds: holds.slice(0, 1) }; // the others say the same
}

/** Names of this repository that hold the one of another network: that can be right, for people to judge. */
export function nameNotes(d: Definition, register: Register, others: readonly Definition[]): string[] {
    return namesTaken(d, register, others.filter((o) => o.id !== d.id)).holds;
}

/** The letters of a name that are not plain ones: whether one passes for another is for people to judge. */
export function letterNotes(d: Definition): string[] {
    return names(d).flatMap((name) => {
        const others = [...new Set(name)].filter((c) => c > '~').map((c) => `U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`);
        return others.length === 0 ? [] : [`name ${JSON.stringify(name)} has ${others.join(' ')}: look at each one next to the names that are here`];
    });
}

/** The hosts of `d` that are on the site of a network of `others`. */
export function siteProblems(d: Definition, others: readonly Definition[]): string[] {
    return d.hosts.flatMap((host) => others.filter((o) => o.id !== d.id && o.hosts.some((h) => sameSite(h, host))).map((o) => `the host ${host} is on the site of ${o.id}`));
}

/** Other signs can pass for letters. */
const NAME = /^(?:(?:^| )\(?[A-Za-z0-9._'&-]+[),:]*)+$/;

/** A definition kept outside this repository: it adds a network, and takes or resembles none that is known here. */
export function outsideProblems(d: Definition, register: Register, known: readonly Definition[]): string[] {
    const problems: string[] = [];
    const entries = register.networks.filter((n) => n.same_as === undefined);
    const owner = (name: string): string | undefined => entries.find((n) => n.id === name || n.name === name)?.id;
    for (const [field, name] of [['id', d.id], ['rank.name', d.rank.name]] as const) {
        const taken = owner(name);
        if (taken !== undefined) problems.push(`${field} "${name}" is the network ${taken}: a definition from outside never replaces one of the register`);
    }
    for (const name of names(d)) {
        const shown = JSON.stringify(name);
        if (!/^[\x20-\x7e]*$/.test(name)) problems.push(`name ${shown} must be ASCII: letters of another script can pass for those of a known name`);
        else if (!NAME.test(name)) problems.push(`name ${shown} must be words with one space between them: letters, digits and - _ . ' & only, "(" in front of a word and ")" "," ":" behind it`);
        if ([...name].length > OUTSIDE.name) problems.push(`name ${shown} must have at most ${OUTSIDE.name} characters`);
    }
    const { is, holds } = namesTaken(d, register, known);
    problems.push(...is, ...holds);
    if (d.hosts.length > OUTSIDE.hosts) problems.push(`hosts: at most ${OUTSIDE.hosts}`);
    problems.push(...siteProblems(d, known));
    const { byte } = d.rank;
    if (byte !== null && useOf(register, byte) !== 'tests') problems.push(`rank.byte must be null, or a number for tests (${register.ranges.filter((r) => r.use === 'tests').map((r) => `${r.from} to ${r.to}`).join(', ')}): ${hex(byte)} is given by the register only, to a network of this repository`);
    if (d.status === 'active' || d.status === 'frozen') problems.push(`status is ${d.status}: a definition from outside is proposed, or reserved with a number for tests`);
    return problems;
}

/**
 * The register with what it copies from the definitions: hosts, and a line
 * without a number for each new network. Numbers, names and states are
 * written by hand only.
 */
export function syncRegister(register: Register, definitions: readonly Definition[]): Register {
    const kept = register.networks
        .map((n) => {
            const d = n.same_as === undefined ? definitions.find((x) => x.id === n.id) : undefined;
            const { name_is, hosts: _, ...rest } = n; // hosts comes last
            return { ...rest, definition: d !== undefined, ...(d === undefined && name_is !== undefined ? { name_is } : {}), hosts: [...d?.hosts ?? []] };
        })
        .filter((n) => n.definition || n.number !== null);
    const added = definitions.filter((d) => !kept.some((n) => n.id === d.id))
        .map((d) => ({ id: d.id, number: null, name: d.rank.name, state: 'proposed' as const, about: names(d)[0] ?? d.id, definition: true, hosts: [...d.hosts] }));
    const last = [...kept.filter((n) => n.number === null), ...added].sort((a, b) => (a.id < b.id ? -1 : 1));
    return { ...register, networks: [...kept.filter((n) => n.number !== null), ...last] };
}

/** register.json, one line per entry. */
export function registerText(register: Register): string {
    const line = (o: object): string => `    { ${Object.entries(o).map(([k, v]) => `"${k}": ${Array.isArray(v) ? `[${v.map((x) => JSON.stringify(x)).join(', ')}]` : JSON.stringify(v)}`).join(', ')} }`;
    return `{\n  "spec": 1,\n  "ranges": [\n${register.ranges.map(line).join(',\n')}\n  ],\n  "networks": [\n${register.networks.map(line).join(',\n')}\n  ]\n}\n`;
}

/** REGISTER.md. */
export function registerPage(register: Register): string {
    const { ranges, networks } = register;
    const taken = new Set(networks.map((n) => n.number));
    const free = ranges.filter((r) => r.use === 'in_order').flatMap((r) => Array.from({ length: r.to - r.from + 1 }, (_, i) => r.from + i)).find((n) => !taken.has(n));
    const rows = networks.map((n) => `| ${n.number === null ? 'none yet' : hex(n.number)} | ${n.number ?? ''} | \`${n.name}\` | ${n.about}${n.same_as === undefined ? '' : `, a second number of ${hex(n.same_as)}`} | ${n.state} | ${n.definition ? `[${n.id}](networks/${n.id}/network.json)` : ''} |`);
    const use = {
        assigned: 'Assigned before this register, or reserved, as the list says. The meaning of an assigned number never changes.',
        in_order: 'Assigned in order, one per network. A network made of many servers takes one number, not one per server.',
        tests: 'For tests only. Never in a released app.',
    };
    return `<!-- Written by "npm run register" from register.json. Change that file, not this one. -->

# Register of RANK numbers

A RANK vote names its network by one number, 0 to 255. This is the one list
that says which number is which network.

| Number | Decimal | RANK name | What it is | State | Definition |
|---|---|---|---|---|---|
${rows.join('\n')}

${free === undefined ? 'No number is free.' : `The next free number is ${hex(free)}.`}

[register.json](register.json) holds the same list as data, with the hosts of
each network.

## Ranges

| Numbers | Use |
|---|---|
${ranges.map((r) => `| ${hex(r.from)} to ${hex(r.to)} | ${use[r.use]} |`).join('\n')}

## States

| State | Meaning |
|---|---|
| proposed | A definition under review. It has no number, or one that is only held for it. |
| reserved | The number is held. Votes on test networks only. |
| active | A Lotus release shows its votes. Apps may write them. |
| frozen | Votes already written stay readable; apps offer no new ones. |

A network moves down this table, never up.

Only the maintainers make a network \`active\`, and only when all of this is true:

- the network has a number, given in this register;
- a Lotus node release that shows the votes of the network is out, or ships
  with this change; \`rank.named_from\` in the definition names that release;
- the definition and its test cases have been reviewed by two maintainers.

Before that, a vote would be paid for and shown by no node. An app that copies a
definition copies its status too, and never sets \`active\` by itself.

Maintainers assign a number when they accept a definition. A number is never
given to another network, even when its network is frozen.

## Vote directions

A vote is **for** (\`OP_1\`) or **against** (\`OP_0\`). \`OP_16\` marks an entry
that names a post without voting. \`OP_2\` to \`OP_15\` are reserved: no app may
write them.
`;
}

/** The two files of the register, up to date with the definitions. Throws, with the path, when a file cannot be used. */
export function updatedRegister(tree: Tree): { 'register.json': string; 'REGISTER.md': string } {
    const definitions = networkIds(tree).map((id) => {
        const path = `networks/${id}/network.json`;
        const d = jsonOf(tree, path) as Partial<Definition> | null;
        const ready = d?.id === id && d.name !== undefined && typeof d.rank?.name === 'string' && Array.isArray(d.hosts);
        if (!ready) throw new Error(`${path}: needs "id": "${id}", a name, rank.name and a list of hosts first; "npm run networks" lists what is wrong`);
        return d as Definition;
    });
    const register = syncRegister(jsonOf(tree, 'register.json') as Register, definitions);
    return { 'register.json': registerText(register), 'REGISTER.md': registerPage(register) };
}
