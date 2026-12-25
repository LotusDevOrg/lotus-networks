/**
 * Votes on a website or on anything with a Wikidata item: the key of an
 * address, and its id on the chain (spec/ENTITIES.md). Not a network of
 * networks/: these rules are the same for every site.
 */
import { readLink, readLocation } from './address.ts';
import { tables, type Definitions } from './definitions.ts';
import type { Target } from './resolve.ts';

export type KeyProblem = 'too_long' | 'scheme' | 'syntax' | 'check_digit';
export type EntityScheme = 'wd' | 'dns';
export interface EntityKey {
    readonly key: string;
    readonly scheme: EntityScheme;
    /** The address is one page of the site, and the vote would count for the whole site: ask before. */
    readonly page: boolean;
}
/** Its kind is none of those a definition can have (kinds/kinds.json). */
export interface EntityTarget extends Omit<Target, 'kind'> {
    readonly network: 'entity';
    readonly kind: 'entity';
    readonly key: string;
}

/** In bytes of UTF-8. */
const KEY_MAX = 200;
const bytesOf = (text: string): number => [...text].reduce((sum, c) => { const n = c.codePointAt(0) ?? 0; return sum + (n < 0x80 ? 1 : n < 0x800 ? 2 : n < 0x10000 ? 3 : 4); }, 0);
const LETTERS = 'abcdefghijklmnopqrstuvwxyz234567';
const ITEM = /^Q[1-9][0-9]{0,18}$/;
const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** 26 letters hold 130 bits: the last two of an id of 128 bits are zero. */
const ID = /^[a-z2-7]{25}[aeimquy4]$/;
/** What follows the host in an address of an item. Wikidata has no page behind one more slash. */
const ITEM_PAGE = /^\/(?:wiki|entity|wiki\/Special:EntityPage)\/([^/?#]+)(?:[?#]|$)/;
const WIKIDATA = new Set(['www.wikidata.org', 'm.wikidata.org', 'wikidata.org']);

const isHost = (host: string): boolean => {
    const labels = host.split('.');
    return labels.length > 1 && host.length <= 253 && labels.every((l) => LABEL.test(l)) && !/^[0-9]+$/.test(labels.at(-1) ?? '');
};
/** The check digit of Luhn: from the right, every second digit doubled, the digits of the results added. */
const luhn = (digits: string): boolean => [...digits].reverse().reduce((sum, d, i) => sum + (i % 2 === 0 ? Number(d) : Math.floor(Number(d) / 5) + (Number(d) * 2) % 10), 0) % 10 === 0;
const digitSum = (digits: string): number => [...digits].reduce((sum, d) => sum + Number(d), 0);

const SCHEMES: Readonly<Record<string, (value: string) => 'syntax' | 'check_digit' | null>> = {
    wd: (v) => (ITEM.test(v) ? null : 'syntax'),
    dns: (v) => (isHost(v) ? null : 'syntax'),
    'fr-siren': (v) => (!/^[0-9]{9}$/.test(v) ? 'syntax' : luhn(v) ? null : 'check_digit'),
    // The establishments of La Poste have numbers with a rule of their own.
    'fr-siret': (v) => (!/^[0-9]{14}$/.test(v) ? 'syntax' : (v.startsWith('356000000') ? digitSum(v) % 5 === 0 : luhn(v)) ? null : 'check_digit'),
    coll: (v) => { const [owner, slug] = [v.slice(0, 26), v.slice(27)]; return ID.test(owner) && v.charAt(26) === ':' && slug.length <= 64 && SLUG.test(slug) ? null : 'syntax'; },
};

/** Why a text is not a key of an entity; null when it is one. */
export function checkKey(key: string): KeyProblem | null {
    if (typeof key !== 'string') return 'scheme';
    if (key.length > KEY_MAX || bytesOf(key) > KEY_MAX) return 'too_long';
    if (/[^\x21-\x7e]/.test(key)) return 'syntax';
    const colon = key.indexOf(':');
    const scheme = key.slice(0, Math.max(colon, 0));
    return Object.hasOwn(SCHEMES, scheme) ? SCHEMES[scheme]?.(key.slice(colon + 1)) ?? null : 'scheme';
}

/** The constants of SHA-256: of the square roots of the first 8 primes, and of the cube roots of the first 64. */
const START = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];
const ROUND = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/** SHA-256 (FIPS 180-4) of ASCII text. By hand: the one of the platform is asynchronous. */
function sha256(text: string): number[] {
    const rotate = (x: number, n: number): number => (x >>> n) | (x << (32 - n));
    const bytes = [...text].map((c) => c.charCodeAt(0));
    const bits = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    bytes.push(0, 0, 0, 0, ...[24, 16, 8, 0].map((n) => (bits >>> n) & 0xff));
    const state = START.slice();
    for (let at = 0; at < bytes.length; at += 64) {
        const w: number[] = [];
        for (let i = 0; i < 64; i++) {
            const word = (n: number): number => w[i - n] ?? 0;
            if (i < 16) w.push(bytes.slice(at + 4 * i, at + 4 * i + 4).reduce((n, b) => (n << 8) | b, 0));
            else {
                const s0 = rotate(word(15), 7) ^ rotate(word(15), 18) ^ (word(15) >>> 3);
                const s1 = rotate(word(2), 17) ^ rotate(word(2), 19) ^ (word(2) >>> 10);
                w.push((word(16) + s0 + word(7) + s1) | 0);
            }
        }
        let [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0] = state;
        for (let i = 0; i < 64; i++) {
            const t1 = (h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + (ROUND[i] ?? 0) + (w[i] ?? 0)) | 0;
            const t2 = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
            [h, g, f, e, d, c, b, a] = [g, f, e, (d + t1) | 0, c, b, a, (t1 + t2) | 0];
        }
        [a, b, c, d, e, f, g, h].forEach((x, i) => { state[i] = ((state[i] ?? 0) + x) | 0; });
    }
    return state.flatMap((x) => [24, 16, 8, 0].map((n) => (x >>> n) & 0xff));
}

/** The id of an entity on the chain, 26 letters; null when `key` is not a key. */
export function entityId(key: string): string | null {
    if (checkKey(key) !== null) return null;
    let [id, held, bits] = ['', 0, 0];
    for (const byte of [...sha256(`lotus-entity-v1\0${key}`).slice(0, 16), 0]) {
        [held, bits] = [((held << 8) | byte) & 0xfff, bits + 8];
        for (; bits >= 5 && id.length < 26; bits -= 5) id += LETTERS.charAt((held >>> (bits - 5)) & 31);
    }
    return id;
}

/** A host without one "www." in front, when two names or more stay. */
const siteOf = (host: string): string => (/^www\.[^.]+\../.test(host) ? host.slice(4) : host);

/**
 * The key of an address: the item of an address of Wikidata, or the host of
 * any other one. An address of Wikidata that is no item has none, and neither
 * has a host of a network or one under it: https://m.x.com/... may show a
 * post, and a vote on the site is not a vote on the post.
 */
export function entityKey(definitions: Definitions, address: string): EntityKey | null {
    const { byHost } = tables(definitions);
    const link = readLink(address);
    if (link === null || [...byHost.keys()].some((h) => `.${link.host}`.endsWith(`.${siteOf(h)}`))) return null;
    if (WIKIDATA.has(link.host)) {
        const at = readLocation(link.rest);
        if (at === null || [...at.query.keys()].some((name) => name !== 'uselang')) return null;
        const item = ITEM_PAGE.exec(link.rest)?.[1] ?? '';
        return ITEM.test(item) ? { key: `wd:${item}`, scheme: 'wd', page: false } : null;
    }
    const key = `dns:${siteOf(link.host)}`;
    // A last name that starts with a digit is a part of an IP address, "0x1" included.
    return /[.][a-z][^.]*$/.test(key) && checkKey(key) === null ? { key, scheme: 'dns', page: !/^[/]?[?]?#?$/.test(link.rest) } : null;
}

/** The target of a vote on a key; null when it is not one. */
export function entityTarget(key: string): EntityTarget | null {
    const profile = entityId(key);
    return profile === null ? null : { network: 'entity', number: 6, kind: 'entity', profile, post: null, claimed: [], key };
}
