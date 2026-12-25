/**
 * Loading definitions (spec/DEFINITION.md). Everything is checked here: an
 * unknown field, kind, codec or reason refuses the whole definition, and the
 * others keep loading.
 */
import { CODECS, type Codec } from './codecs.ts';
import { readJson } from './json.ts';
import { canMeet, lowerAscii, readPart, type Part, type Template } from './template.ts';

export const KINDS = ['post', 'profile', 'message', 'video', 'channel'] as const;
export const REASONS = ['short_link', 'no_author', 'needs_lookup', 'not_an_item'] as const;
export const STATUSES = ['proposed', 'reserved', 'active', 'frozen'] as const;
/** The parts of a target an address may only claim. */
export const CLAIMED = ['profile', 'post'] as const;
/** Why nothing is claimed in an address that holds a profile and a post. */
export const BOUND = ['scoped', 'site_refuses'] as const;
/** How an attribute of a page holds an id. */
export const DECODES = ['text', 'base64url-json'] as const;
export const LANGUAGES = ['en', 'fr', 'de', 'es', 'it', 'ru', 'zh', 'fil', 'tl', 'ceb', 'id'] as const;

export type Kind = (typeof KINDS)[number];
export type Reason = (typeof REASONS)[number];
export type Status = (typeof STATUSES)[number];
export type Claimed = (typeof CLAIMED)[number];
export type Language = (typeof LANGUAGES)[number];

/** What an app may show about a network. */
export interface NetworkInfo {
    readonly id: string;
    readonly name: string | Readonly<Record<Language, string>>;
    /** Offer a new vote only when it is "active". */
    readonly status: Status;
    /** The number of the network in a vote; null until one is assigned. */
    readonly number: number | null;
    /** The name nodes know the network by, from the release `namedFrom`. */
    readonly rankName: string;
    readonly namedFrom: string | null;
    readonly hosts: readonly string[];
    readonly kinds: readonly Kind[];
    /** The attributes an app reads from an element of the network's page and gives to `resolve`; often none. */
    readonly attributes: readonly string[];
    /**
     * The definition is not from this repository, so nobody here tried what it
     * says about its site: see `asWritten`.
     */
    readonly outside: boolean;
}

/** Loaded definitions: made by loadDefinitions only. */
export interface Definitions {
    readonly networks: readonly NetworkInfo[];
}

export interface DefinitionError {
    /** The place of the definition in the list given to loadDefinitions. */
    readonly index: number;
    readonly id: string | null;
    /** The field and what is wrong with it, in English, for authors. */
    readonly message: string;
}

/** An address shape. */
export interface Shape {
    readonly hosts: ReadonlySet<string>;
    readonly path: readonly Template[];
    readonly query: readonly (readonly [string, Template])[];
    readonly more: boolean;
}

/** A part whose id fits in the 8 bytes of a post. */
export type PackedPart = Part & { readonly codec: Codec };

/** One value of an element of the page, and how it must read. */
export interface Reading {
    readonly attr: string;
    /** A field of the JSON object the attribute holds; null for its text. */
    readonly field: string | null;
    readonly is: Template;
}

/** How the targets of one kind are written: the same for every address shape of the kind. */
export interface Form {
    readonly kind: Kind;
    readonly profile: Template;
    readonly post: PackedPart | null;
    readonly permalink: Template;
}

export interface Network {
    readonly info: NetworkInfo;
    /** `page`: what the page must say besides the address; null when the address says it all. */
    readonly targets: readonly { readonly shape: Shape; readonly page: readonly Reading[] | null; readonly form: Form; readonly claimed: readonly Claimed[] }[];
    /** `params`: only when one of these parameters is there; empty for always. */
    readonly refuse: readonly { readonly shape: Shape; readonly params: readonly string[]; readonly reason: Reason }[];
    readonly forms: ReadonlyMap<string, Form>;
    /** Every parameter an entry of targets reads: elsewhere, such a parameter is a second id. */
    readonly params: readonly string[];
}

const PROFILE_MAX = 64;
const NAME_MAX = 64;
/** How long a list can be: far beyond any network, so that no definition can hold the program up. */
const MAX = { hosts: 64, vars: 64, not: 256, targets: 64, refuse: 64, path: 16, query: 8, checks: 8 } as const;
/** Kinds of one thing that somebody made, not of an account. */
export const ITEMS: readonly Kind[] = ['post', 'message', 'video'];
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const RUNS = [LETTERS, LETTERS.toUpperCase(), '0123456789'];
/** Characters a part, a segment or a prefix may hold: they mean only themselves in an address. */
const PLAIN = new Set(RUNS.join('') + '-._~@:+');
const PROFILE_TEXT = new Set([...PLAIN, '/']);
const LINK_TEXT = new Set([...PLAIN, ...'/?=&']);
const QUERY_NAME = new Set(RUNS.join('') + '-._');
/** Characters that show nothing, or change how others are shown: controls, spaces but the plain one, fillers, joiners, variation selectors, tags, private ones. */
const INVISIBLE = [
    [0x00, 0x1f], [0x7f, 0xa0], [0xad, 0xad], [0x34f, 0x34f], [0x61c, 0x61c], [0x115f, 0x1160], [0x1680, 0x1680], [0x17b4, 0x17b5], [0x180b, 0x180f],
    [0x2000, 0x200f], [0x2028, 0x202f], [0x205f, 0x206f], [0x2800, 0x2800], [0x3000, 0x3000], [0x3164, 0x3164], [0xd800, 0xf8ff], [0xfe00, 0xfe0f],
    [0xfeff, 0xfeff], [0xffa0, 0xffa0], [0xfff0, 0xffff], [0x1bca0, 0x1bca3], [0x1d173, 0x1d17a], [0xe0000, 0x10ffff],
] as const;

class Mistake extends Error {}
function fail(at: string, message: string): never {
    throw new Mistake(`${at}: ${message}`);
}

type Json = Readonly<Record<string, unknown>>;
const join = (at: string, key: string | number): string => (at === '' ? String(key) : `${at}.${key}`);

/** An object, whatever its keys. */
function map(value: unknown, at: string): Json {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(at || 'definition', 'must be an object');
    return value as Json;
}

/** An object with all of `required`, maybe some of `optional`, and nothing else. */
function object(value: unknown, at: string, required: readonly string[], optional: readonly string[] = []): Json {
    const o = map(value, at);
    for (const key of Object.keys(o)) if (!required.includes(key) && !optional.includes(key)) fail(join(at, key), 'unknown field');
    for (const key of required) if (!Object.hasOwn(o, key)) fail(join(at, key), 'missing');
    return o;
}

function list(value: unknown, at: string, max: number): readonly unknown[] {
    if (!Array.isArray(value) || value.length === 0) fail(at, 'must be a list with at least one entry');
    if (value.length > max) fail(at, `at most ${max} entries`);
    return value;
}

/** The entries of an object whose keys are free, such as `vars`. */
function entries(value: unknown, at: string, max: number): [string, unknown][] {
    const all = Object.entries(map(value, at));
    if (all.length > max) fail(at, `at most ${max} entries`);
    return all;
}

function string(value: unknown, at: string): string {
    if (typeof value !== 'string' || value === '') fail(at, 'must be a text that is not empty');
    return value;
}

function oneOf<T extends string>(value: unknown, at: string, allowed: readonly T[]): T {
    const found = allowed.find((a) => a === value);
    return found ?? fail(at, `must be one of ${allowed.join(', ')}`);
}

function integer(value: unknown, at: string, min: number, max: number): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) fail(at, `must be a whole number from ${min} to ${max}`);
    return value + 0; // JSON can hold -0, which is not quite 0
}

function madeOf(text: string, chars: ReadonlySet<string>): boolean {
    for (const c of text) if (!chars.has(c)) return false;
    return true;
}

/** Lower-case words and digits with single dashes between them. */
function identifier(value: unknown, at: string): string {
    const id = string(value, at);
    if (id.length > 32 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) fail(at, 'must be 1 to 32 of a-z and 0-9, with single dashes between words');
    return id;
}

function label(value: unknown, at: string): string {
    const text = string(value, at);
    const points = [...text].map((c) => c.codePointAt(0) ?? 0);
    if (points.length > NAME_MAX) fail(at, `must have at most ${NAME_MAX} characters`);
    if (points.some((p) => INVISIBLE.some(([from, to]) => p >= from && p <= to))) fail(at, 'holds an invisible or control character');
    if (text.startsWith(' ') || text.endsWith(' ')) fail(at, 'starts or ends with a space');
    return text;
}

function brand(value: unknown): NetworkInfo['name'] {
    if (typeof value === 'string') return label(value, 'name');
    const names = object(value, 'name', LANGUAGES);
    return Object.freeze(Object.fromEntries(LANGUAGES.map((l) => [l, label(names[l], `name.${l}`)]))) as Record<Language, string>;
}

function host(value: unknown, at: string): string {
    const name = string(value, at);
    const labels = name.split('.');
    if (name.length > 253 || labels.length < 2 || !labels.every((l) => l.length <= 63 && /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(l))) fail(at, 'must be one exact host name in lower case, without a wildcard, a port or a final dot');
    if (labels.some((l) => l.startsWith('xn--'))) fail(at, 'a host name in another script cannot be used');
    if (!/^[a-z]/.test(labels.at(-1) ?? '')) fail(at, 'must be a name, not a number address');
    return name;
}

/** The characters of a class such as "A-Za-z0-9_-". */
function charClass(value: unknown, at: string): ReadonlySet<string> {
    const text = string(value, at);
    const chars = new Set<string>();
    for (let i = 0; i < text.length; i++) {
        const from = text.charAt(i);
        if (!PLAIN.has(from)) fail(at, `"${from}" cannot be used: a class holds A-Z a-z 0-9 - . _ ~ @ : + only`);
        if (text.charAt(i + 1) !== '-' || i + 2 >= text.length) {
            chars.add(from);
            continue;
        }
        const to = text.charAt(i + 2);
        const run = RUNS.find((r) => r.includes(from) && r.includes(to));
        if (run === undefined || run.indexOf(from) >= run.indexOf(to)) fail(at, `"${from}-${to}" is not a range (a dash that means itself comes last)`);
        for (const c of run.slice(run.indexOf(from), run.indexOf(to) + 1)) chars.add(c);
        i += 2;
    }
    return chars;
}

function checkCodec(codec: Codec, part: Part, at: string): void {
    const digits = new Set(RUNS[2]);
    const lowerAndDigits = new Set((RUNS[2] ?? '') + LETTERS);
    const chars = [...part.chars];
    const fits: Record<Codec, [boolean, string]> = {
        'u64': [chars.every((c) => digits.has(c)) && part.max <= 20, 'digits only, at most 20'],
        'base36-u64': [chars.every((c) => lowerAndDigits.has(c)) && part.lower && part.max <= 13, '0-9 and a-z, "case": "lower", at most 13'],
        'base64url8': [!part.lower && part.min === 11 && part.max === 11, 'exactly 11 characters, "case": "exact"'],
        'tid-u64': [!part.lower && part.min === 13 && part.max === 13, 'exactly 13 characters, "case": "exact"'],
    };
    const [ok, rule] = fits[codec];
    if (!ok || part.prefix !== '') fail(at, `${codec} needs ${rule}, and no prefix`);
}

function part(name: string, value: unknown, at: string): Part {
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(name)) fail(at, 'the name of a part is made of a-z, 0-9 and _');
    const o = object(value, at, ['chars', 'min', 'max', 'case'], ['prefix', 'not', 'codec']);
    const chars = charClass(o['chars'], `${at}.chars`);
    const min = integer(o['min'], `${at}.min`, 1, PROFILE_MAX);
    const max = integer(o['max'], `${at}.max`, min, PROFILE_MAX);
    const lower = oneOf(o['case'], `${at}.case`, ['lower', 'exact']) === 'lower';
    const prefix = Object.hasOwn(o, 'prefix') ? string(o['prefix'], `${at}.prefix`) : '';
    if (prefix.length > max || !madeOf(prefix, chars) || (lower && prefix !== lowerAscii(prefix))) fail(`${at}.prefix`, 'the part could never start with it');
    const codec = Object.hasOwn(o, 'codec') ? oneOf(o['codec'], `${at}.codec`, CODECS) : null;
    const base: Part = { name, chars, min, max, lower, prefix, not: new Set(), codec };
    if (codec !== null) checkCodec(codec, base, `${at}.codec`);
    if (!Object.hasOwn(o, 'not')) return base;
    const not = list(o['not'], `${at}.not`, MAX.not).map((w, i) => {
        const word = string(w, `${at}.not.${i}`);
        // A word that can never be met would be a hole nobody sees. Capitals of a to z only: that of "ſ" is "S".
        const capitals = word.replace(/[a-z]/g, (c) => c.toUpperCase());
        if (word !== lowerAscii(word) || (readPart(base, word) ?? readPart(base, capitals)) === null) fail(`${at}.not.${i}`, 'must be in lower case and a value the part could have');
        return word;
    });
    return { ...base, not: new Set(not) };
}

type Parts = ReadonlyMap<string, Part>;
const partsOf = (...templates: Template[]): Part[] => templates.flat().filter((p) => typeof p !== 'string');

/** Read "text{part}text": each part once, and only one way to read a match. */
function template(value: unknown, at: string, parts: Parts, allowed: ReadonlySet<string>): Template {
    const text = string(value, at);
    const pieces: (string | Part)[] = [];
    for (let i = 0; i < text.length;) {
        if (text.charAt(i) === '{') {
            const end = text.indexOf('}', i);
            const name = text.slice(i + 1, end < 0 ? text.length : end);
            const found = end < 0 ? undefined : parts.get(name);
            if (found === undefined) fail(at, `"{${name}" does not name a part of vars`);
            if (typeof pieces.at(-1) === 'object') fail(at, 'two parts need a fixed text between them');
            pieces.push(found);
            i = end + 1;
            continue;
        }
        let end = text.indexOf('{', i);
        if (end < 0) end = text.length;
        const fixed = text.slice(i, end);
        for (const c of fixed) if (!allowed.has(c)) fail(at, `"${c}" cannot be used here`);
        const before = pieces.at(-1);
        const first = fixed.charAt(0);
        if (typeof before === 'object' && (before.chars.has(first) || (before.lower && before.chars.has(lowerAscii(first))))) fail(at, `{${before.name}} may contain "${first}", so its end cannot be told`);
        pieces.push(fixed);
        i = end;
    }
    const names = partsOf(pieces).map((p) => p.name);
    if (new Set(names).size !== names.length) fail(at, 'names one part twice');
    return pieces;
}

function hostList(value: unknown, at: string, known: ReadonlySet<string> | null): Set<string> {
    const hosts = new Set<string>();
    for (const [i, h] of list(value, at, MAX.hosts).entries()) {
        const name = host(h, `${at}.${i}`);
        if (hosts.has(name)) fail(`${at}.${i}`, 'is there twice');
        if (known !== null && !known.has(name)) fail(`${at}.${i}`, 'is not one of the hosts of the network');
        hosts.add(name);
    }
    return hosts;
}

function paramName(name: string, at: string): string {
    if (name === '' || name.length > 32 || !madeOf(name, QUERY_NAME)) fail(at, 'a parameter name is made of A-Z a-z 0-9 - . _');
    return name;
}

function shape(o: Json, at: string, hosts: ReadonlySet<string>, parts: Parts): Shape {
    const path = list(o['path'], `${at}.path`, MAX.path).map((segment) => {
        if (segment === '.' || segment === '..') fail(`${at}.path`, 'a segment cannot be only dots');
        return template(segment, `${at}.path`, parts, PLAIN);
    });
    const query: [string, Template][] = [];
    if (Object.hasOwn(o, 'query')) {
        for (const [name, value] of entries(o['query'], `${at}.query`, MAX.query)) {
            query.push([paramName(name, `${at}.query`), template(value, `${at}.query.${name}`, parts, PLAIN)]);
        }
        if (query.length === 0) fail(`${at}.query`, 'must name at least one parameter');
    }
    const names = partsOf(...path, ...query.map(([, t]) => t)).map((p) => p.name);
    if (new Set(names).size !== names.length) fail(`${at}.path`, 'names one part twice');
    if (Object.hasOwn(o, 'more') && o['more'] !== true) fail(`${at}.more`, 'must be true, or left out');
    return {
        hosts: Object.hasOwn(o, 'host') ? hostList(o['host'], `${at}.host`, hosts) : hosts,
        path, query, more: Object.hasOwn(o, 'more'),
    };
}

/** `page_id`: the reading that gives the id, then those that tie the element to the address. */
function pageId(value: unknown, at: string, parts: Parts): readonly [Reading, ...Reading[]] {
    const o = object(value, at, ['attr', 'decode', 'is', 'checks'], ['field']);
    const attribute = (v: unknown, where: string): string => {
        const name = string(v, where);
        if (name.length > 64 || !/^data(-[a-z0-9]+)+$/.test(name)) fail(where, 'must be the name of a data attribute, in lower case, such as "data-id"');
        return name;
    };
    const fieldName = (v: unknown, where: string): string => {
        const name = string(v, where);
        if (!/^[A-Za-z0-9_-]{1,32}$/.test(name)) fail(where, 'must be 1 to 32 of A-Z a-z 0-9 _ -');
        return name;
    };
    const is = (v: unknown, where: string): Template => template(v, where, parts, PROFILE_TEXT);

    const attr = attribute(o['attr'], `${at}.attr`);
    const json = oneOf(o['decode'], `${at}.decode`, DECODES) === 'base64url-json';
    if (json && !Object.hasOwn(o, 'field')) fail(`${at}.field`, 'missing: which field of the object holds the id');
    if (!json && Object.hasOwn(o, 'field')) fail(`${at}.field`, 'an attribute that is plain text has no fields');
    const id: Reading = { attr, field: json ? fieldName(o['field'], `${at}.field`) : null, is: is(o['is'], `${at}.is`) };

    const readings: [Reading, ...Reading[]] = [id];
    for (const [i, entry] of list(o['checks'], `${at}.checks`, MAX.checks).entries()) {
        const where = `${at}.checks.${i}`;
        const c = object(entry, where, ['is'], ['attr', 'field']);
        if (Object.hasOwn(c, 'attr') === Object.hasOwn(c, 'field')) fail(where, 'must name an attribute or a field, and not both');
        const [other, field] = Object.hasOwn(c, 'attr') ? [attribute(c['attr'], `${where}.attr`), null] : [attr, fieldName(c['field'], `${where}.field`)];
        if (field !== null && !json) fail(`${where}.field`, 'an attribute that is plain text has no fields');
        if (field === null && other === attr) fail(`${where}.attr`, 'is the attribute of the id already');
        if (readings.some((r) => r.attr === other && r.field === field)) fail(`${where}.${field === null ? 'attr' : 'field'}`, 'is read twice');
        readings.push({ attr: other, field, is: is(c['is'], `${where}.is`) });
    }
    return readings;
}

function readClaims(o: Json, at: string, parts: number): readonly Claimed[] {
    if (!Array.isArray(o['claimed'])) fail(`${at}.claimed`, 'must be a list: the parts the address only states, or [] when there are none');
    const given = (o['claimed'] as unknown[]).map((c) => oneOf(c, `${at}.claimed`, CLAIMED));
    const claimed = CLAIMED.filter((c) => given.includes(c));
    if (claimed.length !== given.length) fail(`${at}.claimed`, 'names one part twice');
    const hasPost = Object.hasOwn(o, 'post');
    if (claimed.includes('post') && !hasPost) fail(`${at}.claimed`, 'this target has no post');
    if (Object.hasOwn(o, 'bound')) {
        oneOf(o['bound'], `${at}.bound`, BOUND);
        if (parts < 2) fail(`${at}.bound`, 'only for a target of two parts or more, such as a name and a number');
        if (claimed.length > 0) fail(`${at}.bound`, 'only when nothing is claimed');
    } else if (parts > 1 && claimed.length === 0) {
        fail(`${at}.claimed`, `a target of two parts or more, such as a name and a number: say what it only claims, or why nothing is ("bound": ${BOUND.map((b) => `"${b}"`).join(' or ')})`);
    }
    return Object.freeze(claimed);
}

function permalinkTemplate(value: unknown, at: string, hosts: ReadonlySet<string>, parts: Parts, held: readonly Part[]): Template {
    const text = string(value, at);
    const slash = text.indexOf('/', 8);
    if (!text.startsWith('https://') || slash < 0 || !hosts.has(text.slice(8, slash))) fail(at, 'must start with https://, one of the hosts of the network, and a slash');
    const t = template(text, at, parts, LINK_TEXT);
    const named = new Set(partsOf(t));
    if (named.size !== held.length || held.some((p) => !named.has(p))) fail(at, `must name every part of the target, and no other: ${held.map((p) => `{${p.name}}`).join(' ')}`);
    return t;
}

function network(value: unknown, outside: boolean): Network {
    const spec = map(value, '')['spec'];
    if (spec !== 1) fail('spec', 'must be 1');
    const o = object(value, '', ['spec', 'id', 'name', 'status', 'rank', 'hosts', 'vars', 'targets', 'refuse', 'permalink']);
    const id = identifier(o['id'], 'id');
    const name = brand(o['name']);
    const status = oneOf(o['status'], 'status', STATUSES);

    const r = object(o['rank'], 'rank', ['name', 'byte', 'named_from', 'layout']);
    const rankName = identifier(r['name'], 'rank.name');
    const number = r['byte'] === null ? null : integer(r['byte'], 'rank.byte', 0, 255);
    if (number === null && status !== 'proposed') fail('rank.byte', `a network that is ${status} has a number`);
    const namedFrom = r['named_from'] === null ? null : string(r['named_from'], 'rank.named_from');
    if (namedFrom !== null && !/^(0|[1-9][0-9]{0,3})(\.(0|[1-9][0-9]{0,3})){2}$/.test(namedFrom)) fail('rank.named_from', 'must be a release such as "12.5.0", or null');
    oneOf(r['layout'], 'rank.layout', ['plain']);

    const hosts = hostList(o['hosts'], 'hosts', null);
    const parts = new Map(entries(o['vars'], 'vars', MAX.vars).map(([n, v]) => [n, part(n, v, `vars.${n}`)]));

    const links = map(o['permalink'], 'permalink');
    const forms = new Map<string, Form>();
    const written = new Map<string, [unknown, unknown]>();
    const targets = list(o['targets'], 'targets', MAX.targets).map((entry, i) => {
        const at = `targets.${i}`;
        if (!Object.hasOwn(map(entry, at), 'claimed')) fail(`${at}.claimed`, 'missing: does the site check that the name in the link owns the item? See "Claimed parts" in spec/DEFINITION.md');
        const t = object(entry, at, ['kind', 'path', 'profile', 'claimed'], ['host', 'query', 'more', 'page_id', 'post', 'bound']);
        const kind = oneOf(t['kind'], `${at}.kind`, KINDS);
        const page = Object.hasOwn(t, 'page_id') ? pageId(t['page_id'], `${at}.page_id`, parts) : null;
        if (page !== null && Object.hasOwn(t, 'more')) fail(`${at}.more`, 'an address that needs a page id is exact');
        const s = shape(t, at, hosts, parts);
        const inAddress = new Set(partsOf(...s.path, ...s.query.map(([, q]) => q)));

        const profile = template(t['profile'], `${at}.profile`, parts, PROFILE_TEXT);
        const inProfile = partsOf(profile);
        if (inProfile.length === 0) fail(`${at}.profile`, 'names no part of the address');
        const inId = page === null ? [] : partsOf(page[0].is);
        if (inProfile.some((p) => !inAddress.has(p) && !inId.includes(p))) fail(`${at}.profile`, `names a part that is not in the address${page === null ? '' : ' nor in the page id'}`);
        if (page !== null && inProfile.every((p) => inAddress.has(p))) fail(`${at}.page_id.is`, 'must hold a part of the profile that the address does not have');
        if (profile.reduce((n, p) => n + (typeof p === 'string' ? p.length : p.max), 0) > PROFILE_MAX) fail(`${at}.profile`, `can be longer than ${PROFILE_MAX} bytes`);

        let post: PackedPart | null = null;
        if (Object.hasOwn(t, 'post')) {
            const [only, ...rest] = template(t['post'], `${at}.post`, parts, PLAIN);
            if (typeof only !== 'object' || rest.length > 0 || only.codec === null) fail(`${at}.post`, 'must be one part, and that part needs a codec');
            if (!inAddress.has(only)) fail(`${at}.post`, 'names a part that is not in the address');
            if (inProfile.includes(only)) fail(`${at}.post`, 'names a part that is already in the profile');
            post = only as PackedPart;
        }
        if (page !== null) {
            // An element of another item must never lend its id to this address.
            const checked = new Set(partsOf(...page.slice(1).map((r) => r.is)));
            const loose = [...inAddress].filter((p) => !checked.has(p));
            if (loose.length > 0) fail(`${at}.page_id.checks`, `must compare every part of the address: ${loose.map((p) => `{${p.name}}`).join(' ')}`);
            if (inAddress.size === 0) fail(`${at}.page_id.checks`, 'nothing ties the element to the link: the address has no part to compare');
        }
        const claimed = readClaims(t, at, inProfile.length + (post === null ? 0 : 1));

        const [profileText, postText] = written.get(kind) ?? [t['profile'], t['post']];
        if (profileText !== t['profile']) fail(`${at}.profile`, `every target of the kind "${kind}" must have the same profile`);
        if (postText !== t['post']) fail(`${at}.post`, `every target of the kind "${kind}" must have the same post`);
        let form = forms.get(kind);
        if (form === undefined) {
            if (!Object.hasOwn(links, kind)) fail(`permalink.${kind}`, 'missing');
            if (post === null && ITEMS.includes(kind) && inProfile.length === 1 && typeof profile[0] === 'object') fail(`${at}.profile`, `a ${kind} without its author needs a fixed text in front of its id, such as "${kind.charAt(0)}:": alone, it could be read as an account`);
            // The chain has the profile and the post of a vote, and not its kind; and a vote on a post counts for its profile.
            const owner = (f: Form): boolean => (f.post === null) !== (post === null) && written.get(f.kind)?.[0] === t['profile'];
            const same = [...forms.values()].find((f) => !owner(f) && canMeet(f.profile, profile));
            if (same !== undefined) fail(`${at}.profile`, `one text could be the profile of the kind "${kind}" and of the kind "${same.kind}" and mean two things: start one of them with a fixed text of its own, such as "${kind.charAt(0)}:"`);
            form = { kind, profile, post, permalink: permalinkTemplate(links[kind], `permalink.${kind}`, hosts, parts, post === null ? inProfile : [...inProfile, post]) };
            forms.set(kind, form);
            written.set(kind, [t['profile'], t['post']]);
        }
        return { shape: s, page, form, claimed };
    });
    for (const [i, t] of targets.entries()) if (!targets.some((other) => other.form === t.form && other.page === null)) fail(`targets.${i}.page_id`, `the kind "${t.form.kind}" needs an entry without a page id: the address its permalink leads to`);
    for (const kind of Object.keys(links)) if (!forms.has(kind)) fail(`permalink.${kind}`, 'no target has this kind');

    if (!Array.isArray(o['refuse'])) fail('refuse', 'must be a list ([] when nothing is refused with a reason)');
    if (o['refuse'].length > MAX.refuse) fail('refuse', `at most ${MAX.refuse} entries`);
    const refuse = (o['refuse'] as unknown[]).map((entry, i) => {
        const at = `refuse.${i}`;
        const { query, ...e } = object(entry, at, ['path', 'reason'], ['host', 'query', 'more']);
        const params = query === undefined ? [] : list(query, `${at}.query`, MAX.query).map((name, n, all) => {
            const param = paramName(string(name, `${at}.query.${n}`), `${at}.query.${n}`);
            return all.indexOf(name) === n ? param : fail(`${at}.query.${n}`, 'is there twice');
        });
        return { shape: shape(e, at, hosts, parts), params, reason: oneOf(e['reason'], `${at}.reason`, REASONS) };
    });

    const read = targets.flatMap((t) => t.page ?? []);
    const used = new Set([...[...targets, ...refuse].flatMap(({ shape: s }) => partsOf(...s.path, ...s.query.map(([, q]) => q))), ...partsOf(...read.map((r) => r.is))]);
    for (const p of parts.values()) if (!used.has(p)) fail(`vars.${p.name}`, 'nothing uses this part');

    // Those that need the page come last: they never speak before an address that is a target by itself.
    targets.sort((a, b) => Number(a.page !== null) - Number(b.page !== null));
    const info: NetworkInfo = Object.freeze({ id, name, status, number, rankName, namedFrom, hosts: Object.freeze([...hosts]), kinds: Object.freeze([...forms.values()].map((f) => f.kind)), attributes: Object.freeze([...new Set(read.map((r) => r.attr))]), outside });
    return { info, targets, refuse, forms, params: [...new Set(targets.flatMap((t) => t.shape.query.map(([name]) => name)))] };
}

/**
 * Whether two hosts can be one site: they end in the same two names. Under a
 * longer suffix (co.uk) two strangers count as one site too: a definition
 * from outside is refused rather than let onto the site of another network.
 */
export function sameSite(a: string, b: string): boolean {
    const end = (host: string): string => host.split('.').slice(-2).join('.');
    return end(a) === end(b);
}

/** What a definition from outside may be: see "Definitions kept elsewhere". */
export const OUTSIDE = { name: 32, hosts: 8, firstNumber: 240 } as const;

function checkOutside({ info }: Network, ours: readonly Network[]): void {
    if (info.status === 'active' || info.status === 'frozen') fail('status', `is ${info.status}: a definition from outside is proposed, or reserved with a number for tests`);
    if (info.number !== null && info.number < OUTSIDE.firstNumber) fail('rank.byte', `must be null, or a number for tests (${OUTSIDE.firstNumber} to 255): the others are given by the register only`);
    for (const name of typeof info.name === 'string' ? [info.name] : Object.values(info.name)) if (name.length > OUTSIDE.name || [...name].some((c) => c > '~')) fail('name', `must be ASCII, at most ${OUTSIDE.name} characters`);
    if (info.hosts.length > OUTSIDE.hosts) fail('hosts', `at most ${OUTSIDE.hosts}`);
    for (const [i, host] of info.hosts.entries()) {
        const taken = ours.find((n) => n.info.hosts.some((h) => sameSite(h, host)));
        if (taken !== undefined) fail(`hosts.${i}`, `is on the site of ${taken.info.id}`);
    }
}

interface Loaded { readonly byHost: ReadonlyMap<string, Network>; readonly byId: ReadonlyMap<string, Network>; readonly byNumber: ReadonlyMap<number, Network> }
const loaded = new WeakMap<Definitions, Loaded>();

/** The tables behind loaded definitions. Anything else is a programming error, not an input. */
export function tables(definitions: Definitions): Loaded {
    const found = loaded.get(definitions);
    if (found === undefined) throw new TypeError('lotus-networks: definitions must come from loadDefinitions');
    return found;
}

/** What a network has for itself only. */
const claimsOf = ({ info }: Network): string[] => [`the id ${info.id}`, `the RANK name ${info.rankName}`, ...(info.number === null ? [] : [`the number ${info.number}`]), ...info.hosts.map((h) => `the host ${h}`)];

/**
 * Load definitions: each entry is the content of a network.json, as text or
 * already parsed. A definition with a mistake is left out and reported; two
 * that claim the same host, id, number or RANK name are both left out.
 *
 * `outside` is for definitions that are not of this repository, such as those
 * that come with a module: they never take the place of one of `sources`, and
 * follow the rules of "Definitions kept elsewhere". In the errors, their index
 * goes on after `sources`.
 */
export function loadDefinitions(sources: readonly unknown[], outside: readonly unknown[] = []): { definitions: Definitions; errors: DefinitionError[] } {
    const errors: DefinitionError[] = [];
    const kept: Network[] = [];
    let taken = new Map<string, number>();

    const load = (list: readonly unknown[], first: number, check: ((net: Network) => void) | null): Network[] => {
        const good: { index: number; net: Network }[] = [];
        for (const [i, source] of list.entries()) {
            const index = first + i;
            let id: string | null = null;
            try {
                const value: unknown = typeof source === 'string' ? readJson(source) : source;
                const given = typeof value === 'object' && value !== null ? (value as Json)['id'] : null;
                id = typeof given === 'string' ? given : null;
                const net = network(value, check !== null);
                check?.(net);
                good.push({ index, net });
            } catch (e) {
                // Whatever happens in one definition, the others load.
                const what = e instanceof Mistake || e instanceof SyntaxError ? '' : 'cannot be read: ';
                errors.push({ index, id, message: what + (e instanceof Error ? e.message : String(e)) });
            }
        }
        const claims = new Map(taken);
        for (const { net } of good) for (const c of claimsOf(net)) claims.set(c, (claims.get(c) ?? 0) + 1);
        for (const { index, net } of good) {
            const contested = claimsOf(net).filter((c) => (claims.get(c) ?? 0) > 1);
            if (contested.length === 0) kept.push(net);
            else errors.push({ index, id: net.info.id, message: `another definition also claims ${contested.join(', ')}` });
        }
        taken = claims;
        return good.map(({ net }) => net);
    };
    const ours = load(sources, 0, null);
    load(outside, sources.length, (net) => checkOutside(net, ours));

    const definitions: Definitions = Object.freeze({ networks: Object.freeze(kept.map((n) => n.info)) });
    loaded.set(definitions, {
        byHost: new Map(kept.flatMap((n) => n.info.hosts.map((h) => [h, n] as const))),
        byId: new Map(kept.map((n) => [n.info.id, n])),
        byNumber: new Map(kept.flatMap((n) => (n.info.number === null ? [] : [[n.info.number, n] as const]))),
    });
    return { definitions, errors: errors.sort((a, b) => a.index - b.index) };
}
