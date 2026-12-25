/** From an address to a vote target and back. Pure: no request, no clock, no state. */
import { readLink, readLocation, type Link, type Location } from './address.ts';
import { decodeId, encodeId } from './codecs.ts';
import { CLAIMED, ITEMS, tables, type Claimed, type Definitions, type Form, type Kind, type Network, type Reading, type Reason, type Shape } from './definitions.ts';
import { readFields } from './fields.ts';
import { fillTemplate, lowerAscii, matchTemplate, type Values } from './template.ts';

/** What a vote is on. */
export interface Target {
    /** The id of the definition. */
    readonly network: string;
    /** The number of the network in a vote; null until one is assigned. */
    readonly number: number | null;
    readonly kind: Kind;
    /** As it is written on the chain. */
    readonly profile: string;
    /** The item, as a decimal number from 1 to 2^64-1; null for none. */
    readonly post: string | null;
    /**
     * The parts the address only states and the site does not enforce. Not
     * empty: check them, or say so to the user, before a vote
     * (spec/DEFINITION.md, "Claimed parts").
     */
    readonly claimed: readonly Claimed[];
}

/** An address leads to a target, or to one of the reasons why not. */
export type Resolution =
    | { readonly result: 'target'; readonly target: Target }
    /** A known address shape that cannot be a target. */
    | { readonly result: 'refused'; readonly network: string; readonly reason: Reason }
    /** A host of this network, and nothing its definition describes. */
    | { readonly result: 'no_match'; readonly network: string }
    /** A well-formed address on a host of no definition. */
    | { readonly result: 'not_a_network' }
    /** Not an https address, or one that could deceive. */
    | { readonly result: 'bad_address' };

/** The answer for a text; it may hold no link, or links to several items. */
export type TextResolution = Resolution | { readonly result: 'several_targets' } | { readonly result: 'no_link' };

/**
 * ONE element of the page an app shows (spec/DEFINITION.md, "An id that only
 * the page has"). The app reads both fields itself; a page module only points
 * at the element.
 */
export interface Page {
    /** The address of the page the element is on. On a page of another site the attributes count for nothing. */
    readonly address: string;
    /** The attributes of the element, by name: those of NetworkInfo.attributes. */
    readonly attributes: Readonly<Record<string, string | null>>;
}

const ATTRIBUTE_MAX = 4096;

/** The attributes, when the element is on a page of the network itself: anyone can write them anywhere else. */
function ownAttributes({ info }: Network, page: Partial<Page> | null | undefined): object | null {
    const link = readLink(page?.address);
    if (link === null || !info.hosts.includes(link.host) || readLocation(link.rest) === null) return null;
    const attributes: unknown = page?.attributes;
    return typeof attributes === 'object' ? attributes : null;
}

/** Whether the element says what the entry needs; the parts it gives are added to `values`. */
function matchElement(readings: readonly Reading[], attributes: object, values: Values): boolean {
    return readings.every(({ attr, field, is }) => {
        const held: unknown = Object.hasOwn(attributes, attr) ? (attributes as Record<string, unknown>)[attr] : null;
        if (typeof held !== 'string' || held.length > ATTRIBUTE_MAX) return false;
        const text = field === null ? held : readFields(held)?.get(field);
        return text !== undefined && matchTemplate(is, text, values);
    });
}

function matchShape(shape: Shape, { host }: Link, at: Location): Values | null {
    if (!shape.hosts.has(host)) return null;
    if (shape.more ? at.path.length < shape.path.length : at.path.length !== shape.path.length) return null;
    const values: Values = new Map();
    for (const [i, segment] of shape.path.entries()) if (!matchTemplate(segment, at.path[i] ?? '', values)) return null;
    if (shape.query.length > 0 && at.hiddenName) return null;
    for (const [name, template] of shape.query) {
        const value = at.query.get(name);
        if (value === undefined || value === null || !matchTemplate(template, value, values)) return null;
    }
    return values;
}

/** The address has a parameter that another entry reads as an id: it names two things, and the site may open either. */
function namesAnother(params: readonly string[], shape: Shape, at: Location): boolean {
    return params.length > 0 && (at.hiddenName || params.some((p) => at.query.has(p) && !shape.query.some(([name]) => name === p)));
}

type Item = Pick<Target, 'network' | 'kind' | 'profile' | 'post'>;
const sameItem = (a: Item, b: Item): boolean => a.network === b.network && a.kind === b.kind && a.profile === b.profile && a.post === b.post;

/** Two readings of one item: the item with every claim of both. Two items: null. */
function merge(a: Target, b: Target): Target | null {
    if (!sameItem(a, b)) return null;
    return { ...a, claimed: CLAIMED.filter((c) => a.claimed.includes(c) || b.claimed.includes(c)) };
}

/**
 * Where an address leads. Never throws, whatever the address. `page` is only
 * for an address that has a name and not the permanent id: it can turn the
 * refusal "needs_lookup" into a target, and changes no other answer. When two
 * entries read two ids from the page, that refusal stays.
 */
export function resolve(definitions: Definitions, address: string, page?: Page): Resolution {
    const { byHost } = tables(definitions);
    const link = readLink(address);
    if (link === null) return { result: 'bad_address' };
    const net = byHost.get(link.host);
    if (net === undefined) return { result: 'not_a_network' };
    const at = readLocation(link.rest);
    if (at === null) return { result: 'bad_address' };
    const network = net.info.id;
    const reasons = net.refuse.flatMap(({ shape, params, reason: r }) => (matchShape(shape, link, at) !== null && (params.length === 0 || at.hiddenName || params.some((p) => at.query.has(p))) ? [r] : []));
    // The page can answer a look-up, and no other refusal, wherever it stands in the list.
    const final = reasons.find((r) => r !== 'needs_lookup');
    if (final !== undefined) return { result: 'refused', network, reason: final };
    const refused = reasons.length > 0;
    let reason: Reason | null = refused ? 'needs_lookup' : null;

    const attributes = ownAttributes(net, page);
    let found: Target | null = null;
    let alone = false; // found without the page
    for (const { shape, page: readings, form, claimed } of net.targets) {
        if (refused && readings === null) continue;
        if (alone && readings !== null) break; // a target by itself: the page changes nothing
        const values = namesAnother(net.params, shape, at) ? null : matchShape(shape, link, at);
        if (values === null) continue;
        if (readings !== null) {
            reason = 'needs_lookup';
            if (attributes === null || !matchElement(readings, attributes, values)) continue;
        }
        const target = makeTarget(net, form, values, claimed);
        if (target === null) continue;
        found = found === null ? target : merge(found, target);
        if (found === null) break; // two entries say two things
        alone = readings === null;
    }
    if (found !== null) return { result: 'target', target: found };
    return reason === null ? { result: 'no_match', network } : { result: 'refused', network, reason };
}

function makeTarget({ info }: Network, form: Form, values: Values, claimed: readonly Claimed[]): Target | null {
    const profile = fillTemplate(form.profile, values);
    const post = form.post === null ? null : encodeId(form.post.codec, values.get(form.post.name) ?? '');
    // Neither happens after a match: a definition is loaded only when its address shapes hold every part.
    if (profile === null || (form.post !== null && post === null)) return null;
    return { network: info.id, number: info.number, kind: form.kind, profile, post: post === null ? null : post.toString(), claimed };
}

/** A decimal number as a vote carries it: 1 to 2^64-1, no leading zero. */
export function readPost(post: unknown): bigint | null {
    return typeof post === 'string' ? encodeId('u64', post) : null;
}

/** The parts of a target of this form, or null when the form cannot have made it. */
export function partsOfTarget(form: Form, profile: unknown, post: unknown): Values | null {
    const values: Values = new Map();
    if (typeof profile !== 'string' || !matchTemplate(form.profile, profile, values) || fillTemplate(form.profile, values) !== profile) return null;
    if (form.post === null) return post === null ? values : null;
    const n = readPost(post);
    const id = n === null ? null : decodeId(form.post.codec, n);
    if (id === null || !matchTemplate([form.post], id, values)) return null;
    return values;
}

/**
 * The one address of a target, to show and to open; null when there is none.
 * It always leads back to the same target.
 */
export function permalink(definitions: Definitions, target: Item): string | null {
    const { byId } = tables(definitions);
    if (typeof target !== 'object' || target === null) return null;
    const form = byId.get(target.network)?.forms.get(target.kind);
    const values = form === undefined ? null : partsOfTarget(form, target.profile, target.post);
    const address = form === undefined || values === null ? null : fillTemplate(form.permalink, values);
    if (address === null) return null;
    const back = resolve(definitions, address);
    return back.result === 'target' && sameItem(back.target, target) ? address : null;
}

/**
 * Whether the author in a target is only "as written in the link", so that an
 * app confirms it, or says so, before a vote: something is claimed, or the
 * definition is from outside and the target is an item or has more than one
 * part (spec/DEFINITION.md, "Definitions kept elsewhere").
 */
export function asWritten(definitions: Definitions, target: Target): boolean {
    const net = tables(definitions).byId.get(target.network);
    const form = net?.forms.get(target.kind);
    if (net === undefined || form === undefined || target.claimed.length > 0) return true;
    return net.info.outside && (ITEMS.includes(form.kind) || form.profile.filter((p) => typeof p !== 'string').length + (form.post === null ? 0 : 1) > 1);
}

export const TEXT_MAX = 16384;
const LINKS_MAX = 32;
const CLOSING_MAX = 64;
/** Characters that end a word: white space, quotes, angle brackets. */
const ENDS = new Set('\t\n\v\f\r "<>`\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000');
/** What may stand right before a link, besides a character that is not ASCII. */
const BEFORE = "([{'*,;:!|";
/** What may stand right after a link without being part of it. */
const AFTER = ".,;:!?)]}'*|";
/** Marks of emphasis that can also be part of an id. */
const EMPHASIS = '_~';
/** Marks of punctuation that are not ASCII and that nobody takes for a part of an address. Ranges of code points. */
const MARKS: readonly (readonly [number, number])[] = [
    [0xab, 0xab], [0xbb, 0xbb], [0x2018, 0x201f], [0x2039, 0x203a], [0x203c, 0x203c], [0x2047, 0x2049], [0x3001, 0x3002], [0x3008, 0x3011], [0x3014, 0x301b], [0x301d, 0x301f],
    [0xff01, 0xff01], [0xff08, 0xff09], [0xff0c, 0xff0c], [0xff1b, 0xff1b], [0xff1f, 0xff1f], [0xff3b, 0xff3b], [0xff3d, 0xff3d], [0xff5b, 0xff5b], [0xff5d, 0xff5d], [0xff5f, 0xff64],
];
/** Letters of the scripts that are written without spaces: kana, Han, Hangul. */
const UNSPACED: readonly (readonly [number, number])[] = [[0x3041, 0x3096], [0x30a1, 0x30fa], [0x30fc, 0x30fc], [0x4e00, 0x9fff], [0xac00, 0xd7a3]];
/** Those that are a numeral, also a formal one, or look like a digit, a dash, a slash or a box in the place of one. */
const LIKE_DIGITS = '\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341\u767e\u5343\u4e07\u842c\u4ebf\u5104\u5146\u96f6\u4e24\u5169\u5eff\u5345\u534c\u4e17\u5e7a\u5f0c\u5f0d\u5f0e'
    + '\u58f1\u58f9\u5f10\u8d30\u8cb3\u8cae\u53c2\u53c1\u53c3\u53c4\u8086\u4f0d\u9678\u9646\u6f06\u67d2\u634c\u7396\u62fe\u4f70\u4edf\u9621\u964c'
    + '\u4e28\u4e3f\u53e3\u5de5\u535c\u30ce\u30cb\u30ed\u30a8\u30fc';
/** Two of these say that a link was cut short. */
const DOTS = /[.\u3002\uff61,\u3001\uff64\uff0c]{2}/;
/** Characters nobody sees: direction marks, joiners, spaces without width. */
const HIDDEN: readonly (readonly [number, number])[] = [[0x200b, 0x200f], [0x2060, 0x2060], [0x2066, 0x2069], [0xfeff, 0xfeff]];
const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** A character that belongs to a word. */
const WORD = /[A-Za-z0-9]/;
const HOST_CHARS = new Set('abcdefghijklmnopqrstuvwxyz0123456789.-');

/** Percent signs undone in one step, also those that hide another percent sign: "%2F" and "%252f" are "/". */
const plainText = (text: string): string => lowerAscii(text.replace(/%(?:25)*([0-9A-Fa-f]{2})/g, (_, digits: string) => String.fromCharCode(parseInt(digits, 16))));
const NAMED: Readonly<Record<string, string>> = { sol: '/', bsol: '\\', colon: ':', period: '.' };
/** The characters that the source of a page writes by number or name: "&#47;", "&#x2F;", "&sol;" and "&amp;sol;" are "/". */
const named = (text: string): string => text.replace(/&(?:amp;)*(?:#(?:0*([0-9]{2,3})(?![0-9])|x0*([2-7][0-9a-f])(?![0-9a-f]));?|(b?sol|colon|period);)/g, (all, decimal?: string, hex?: string, name?: string) => {
    const code = decimal === undefined ? parseInt(hex ?? '', 16) : Number(decimal);
    return name !== undefined ? NAMED[name] ?? all : code > 0x20 && code < 0x7f ? lowerAscii(String.fromCharCode(code)) : all;
});
/** Both undone, with every slash as "/", and right behind the host: "x.com.:443\" is "x.com/". */
const unhide = (text: string): string => named(plainText(text)).replaceAll('\\', '/').replace(/\.?(?::[0-9]+)?\//g, '/');

/** The host a run of its characters ends with: "...x.com" and "-x.com" are x.com behind a mark of the text, "not-x.com" is another one. */
const hostAtEnd = (run: string): string => run.replace(/^(?:.*[.-]{2}|[.-])/, '');

/**
 * Whether a piece of a word holds a link, in clear or behind percent signs:
 * "://", or a host of a known network and a slash. Beside another link the
 * host may be `glued` to what stands before it.
 */
function holdsLink(byHost: ReadonlyMap<string, Network>, piece: string, glued: boolean): boolean {
    const plain = unhide(piece);
    if (plain.includes('://')) return true;
    const text = plain.replace(/\.?:\//g, '/'); // "x.com:/" is "x.com/" too
    const hosts = glued ? [...byHost.keys()] : [];
    let start = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text.charAt(i);
        if (c === '/' && (glued ? hosts.some((h) => text.endsWith(h, i)) : byHost.has(hostAtEnd(text.slice(start, i))))) return true;
        if (!HOST_CHARS.has(c)) start = i + 1;
    }
    return false;
}

/** One link: where it starts, its characters to the end of its word, and what stands behind it in "[address](address)". */
interface Place { readonly at: number; readonly word: string; readonly behind: string }

const among = (ranges: readonly (readonly [number, number])[], c: string): boolean => {
    const code = c.codePointAt(0) ?? 0;
    return ranges.some(([from, to]) => code >= from && code <= to);
};

/** "[address](address)": the address, and what is behind both. Null when the two differ in anything. */
function shownTwice(word: string, at: number): { address: string; behind: string } | null {
    const end = at > 0 && word.charAt(at - 1) === '[' ? word.indexOf('](', at) : -1;
    if (end < 0) return null;
    const address = word.slice(at, end);
    return word.startsWith(`${address})`, end + 2) ? { address, behind: word.slice(end + 2 + address.length + 1) } : null;
}

/** The links of a text; null for one that cannot be read. */
function linksOf(byHost: ReadonlyMap<string, Network>, text: string): (Place | null)[] {
    const links: (Place | null)[] = [];
    let start = 0;
    for (let end = 0; end <= text.length && links.length <= LINKS_MAX; end++) {
        if (end < text.length && !ENDS.has(text.charAt(end))) continue;
        const word = lowerAscii(text.slice(start, end));
        const scheme = word.indexOf('://');
        if (scheme < 0) {
            if (holdsLink(byHost, word, false)) links.push(null);
        } else {
            const at = scheme - 5;
            let before = at;
            while (before > 0 && EMPHASIS.includes(word.charAt(before - 1))) before--;
            const readable = at >= 0 && word.startsWith('https', at) && (before === 0 || word.charCodeAt(before - 1) >= 0x80 || BEFORE.includes(word.charAt(before - 1)));
            const { address, behind } = (readable ? shownTwice(text.slice(start, end), at) : null) ?? { address: text.slice(readable ? start + at : end, end), behind: '' };
            links.push(readable ? { at: start + at, word: address, behind } : null);
            // Anything after its host that reads as a link too, or in front of it: two links in one word.
            const own = readable ? address : word.slice(Math.max(at, 0));
            const host = own.slice(own.indexOf('://') + 3).search(/[/?#]/);
            const pieces = [word.slice(0, readable ? at : scheme), host < 0 ? '' : own.slice(own.indexOf('://') + 3 + host), behind];
            if (pieces.some((piece) => holdsLink(byHost, piece, true))) links.push(null);
        }
        start = end + 1;
    }
    return links;
}

/** Whether a mark such as "_" opens an emphasis in the text: nothing that belongs to a word stands before it, and no end of a word behind it. */
function opens(mark: string, text: string): boolean {
    for (let i = text.indexOf(mark); i >= 0 && i < text.length; i = text.indexOf(mark, i + 1)) {
        if (!WORD.test(text.charAt(i - 1)) && (i + 1 === text.length || !ENDS.has(text.charAt(i + 1)))) return true;
    }
    return false;
}

/**
 * Whether nothing behind a link in its word can belong to the address: only
 * marks and closing characters stand there; or, right behind the `number` that
 * ends the link, letters of a script written without spaces. This names what may
 * stand there. Whatever else does, there is no target.
 */
function endsBefore(behind: string, last: string, number: boolean): boolean {
    const seen = [...behind].filter((c) => !among(HIDDEN, c));
    const mark = (c: string): boolean => AFTER.includes(c) || among(MARKS, c);
    if (DOTS.test(last + seen.join(''))) return false;
    if (seen.every(mark)) return seen.length <= CLOSING_MAX;
    const [first = ''] = behind;
    return number && among(UNSPACED, first) && !LIKE_DIGITS.includes(first) && seen.every((c) => mark(c) || among(UNSPACED, c));
}

/** One link of a text. No address holds a character that is not ASCII: the first one behind the host may end the link. */
function readLinkAt(definitions: Definitions, text: string, { at, word, behind }: Place): TextResolution {
    const closing = AFTER + [...EMPHASIS].filter((mark) => opens(mark, text.slice(0, at))).join('');
    const cut = word.search(/[^\0-\x7f]/);
    const link = cut < 0 ? word : word.slice(0, cut);
    const answer = readAscii(definitions, link, closing);
    if (answer.result !== 'target') return cut < 0 || answer.result === 'several_targets' ? answer : { result: 'bad_address' };
    // The number of a post: another digit makes another one, and a letter none at all.
    const { post } = answer.target;
    const goesOn = (c: string): TextResolution => resolve(definitions, link + c);
    const longer = goesOn('0');
    const number = cut >= 0 && post !== null && link.endsWith(post) && !(longer.result === 'target' && sameItem(answer.target, longer.target)) && [...LETTERS].every((c) => ['no_match', 'bad_address'].includes(goesOn(c).result));
    return (cut < 0 || endsBefore(word.slice(cut), link.slice(-1), number)) && endsBefore(behind, '', false) ? answer : { result: 'bad_address' };
}

/** One link, with and without the closing characters that may not belong to it. */
function readAscii(definitions: Definitions, link: string, closing: string): TextResolution {
    let end = link.length;
    while (closing.includes(link.charAt(end - 1))) end--;
    // A link cut short ("https://…/123...") is not the link that was meant.
    if (link.length - end > CLOSING_MAX || link.includes('..', end)) return { result: 'bad_address' };
    // Each closing character may belong to the id: every reading must agree.
    let answer = resolve(definitions, link);
    for (let to = link.length - 1; to >= end; to--) {
        const next = resolve(definitions, link.slice(0, to));
        if (answer.result === 'target' && next.result === 'target') {
            const target = merge(answer.target, next.target);
            if (target === null) return { result: 'several_targets' };
            answer = { result: 'target', target };
        } else if (answer.result === 'target' || answer.result === 'refused') {
            if ((next.result === 'target' || next.result === 'refused') && next.result !== answer.result) return { result: 'several_targets' };
        } else answer = next;
    }
    // One further in, with no letter or digit behind it ("_see https://.../@alice_/"), may have closed the text too. It can only take the target away.
    let loose = false;
    for (let i = end - 1; i >= 'https://'.length && answer.result === 'target'; i--) {
        if (!closing.includes(link.charAt(i))) loose = !WORD.test(link.charAt(i));
        else if (loose) {
            const next = resolve(definitions, link.slice(0, i));
            if (next.result === 'refused' || (next.result === 'target' && !sameItem(answer.target, next.target))) return { result: 'several_targets' };
        }
    }
    return answer;
}

/**
 * The target of a shared or pasted text with one link, or with a link that is
 * repeated. When any link of several cannot be read, gives no target or gives
 * another one, the app cannot know which one is meant: no target.
 */
export function resolveText(definitions: Definitions, text: string): TextResolution {
    const { byHost } = tables(definitions);
    const [first, ...others] = typeof text === 'string' && text.length <= TEXT_MAX ? linksOf(byHost, text) : [];
    if (first === undefined) return { result: 'no_link' };
    if (others.length >= LINKS_MAX) return { result: 'several_targets' };
    let answer: TextResolution = first === null ? { result: 'bad_address' } : readLinkAt(definitions, text, first);
    for (const link of others) {
        const next = link === null ? null : readLinkAt(definitions, text, link);
        const target = answer.result === 'target' && next?.result === 'target' ? merge(answer.target, next.target) : null;
        if (target === null) return { result: 'several_targets' };
        answer = { result: 'target', target };
    }
    return answer;
}
