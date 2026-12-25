/** The files of a network as the checks use them (their shape is checked with the schemas first). */
import type { Claimed, Direction, Kind, Page, Reason, Status } from '../../resolver-ts/src/index.ts';

export interface Expected { kind: Kind; profile: string; post?: string; claimed: Claimed[] }
/** An element of a page; `base64url` gives the text behind an attribute. */
export interface PageText { address?: string; attributes: Record<string, string | { base64url: string }> }
export interface Vectors {
    network: string;
    target: (Expected & { address: string; permalink: string })[];
    same: { address: string; claimed: Claimed[]; variants: string[] }[];
    none: { address: string; reason?: Reason }[];
    forgery: string[];
    short_link: string[];
    page_id?: { address: string; page: PageText; target: (Expected & { permalink: string }) | null }[];
    not_the_same?: [string, string][];
    claimed?: { pairs: [string, string][]; entries: { entry: number; address: string; claimed: Claimed[] }[] };
    chain?: { address: string; direction: Direction; script: string }[];
    old?: { script: string; direction: Direction; kind: Kind | null; profile: string; post?: string }[];
    breaking?: { group: string; case: string; page?: PageText; why: string }[];
}
export interface Definition {
    id: string;
    name: string | Record<string, string>;
    status: Status;
    hosts: string[];
    rank: { name: string; byte: number | null; named_from: string | null };
    vars: Record<string, unknown>;
    targets: { kind: Kind; host?: string[]; path: string[]; query?: Record<string, string>; more?: true; page_id?: { attr: string }; profile: string; post?: string; claimed: Claimed[] }[];
    refuse: { host?: string[]; path: string[]; reason: Reason }[];
    permalink: Record<string, string>;
}
export interface RegisterEntry {
    id: string;
    number: number | null;
    name: string;
    state: Status;
    about: string;
    /** A second number of the same network. */
    same_as?: number;
    definition: boolean;
    /** Without a definition: how other names are compared with this one. */
    name_is?: 'brand' | 'word';
    hosts: string[];
}
export interface Register {
    ranges: { from: number; to: number; use: 'assigned' | 'in_order' | 'tests' }[];
    networks: RegisterEntry[];
}

/** The page as an app gives it, with the attributes as they are written there. */
export function pageOf({ address, attributes }: PageText): Partial<Page> & Pick<Page, 'attributes'> {
    const held = Object.entries(attributes).map(([attr, text]) => [attr, typeof text === 'string' ? text : Buffer.from(text.base64url, 'utf8').toString('base64url')]);
    return { ...(address === undefined ? {} : { address }), attributes: Object.fromEntries(held) as Record<string, string> };
}

/**
 * The same definition with one entry of targets, or one of refuse, and only
 * the parts it uses. With an entry that needs a page goes the first of its
 * kind that does not: a definition is not complete without it.
 */
export function only(d: Definition, list: 'targets' | 'refuse', index: number): Definition {
    const plain = (kind?: Kind) => d.targets.filter((t) => t.page_id === undefined && (kind === undefined || t.kind === kind)).slice(0, 1);
    const entry = list === 'targets' ? d.targets.slice(index, index + 1) : [];
    // A definition needs a target; when a refuse entry is wanted, the first one goes with it.
    const targets = list === 'refuse' ? plain() : entry[0]?.page_id === undefined ? entry : [...plain(entry[0].kind), ...entry];
    const refuse = list === 'refuse' ? d.refuse.slice(index, index + 1) : [];
    const used = JSON.stringify([targets, refuse]);
    const kinds = new Set<string>(targets.map((t) => t.kind));
    return {
        ...d, targets, refuse,
        vars: Object.fromEntries(Object.entries(d.vars).filter(([name]) => used.includes(`{${name}}`))),
        permalink: Object.fromEntries(Object.entries(d.permalink).filter(([kind]) => kinds.has(kind))),
    };
}
