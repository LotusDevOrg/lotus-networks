/** The plain vote script of RANK (spec/TARGETS.md): written, and read back. */
import { CLAIMED, tables, type Definitions } from './definitions.ts';
import { partsOfTarget, readPost, type Target } from './resolve.ts';

export type Direction = 'for' | 'against';

/** A plain vote as it stands on the chain. */
export interface Vote {
    readonly direction: Direction;
    /** The number of the network. */
    readonly number: number;
    readonly profile: string;
    /** A decimal number; null for none. */
    readonly post: string | null;
}

const OP_RETURN = 0x6a;
const DIRECTIONS: Record<Direction, number> = { for: 0x51, against: 0x00 };
const RANK = [0x52, 0x41, 0x4e, 0x4b];
const PROFILE_MAX = 64;
const LABEL_MAX = 48;

const plainText = (text: string): boolean => {
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) < 0x21 || text.charCodeAt(i) > 0x7e) return false;
    return text.length > 0 && text.length <= PROFILE_MAX;
};

/**
 * The script of a vote: OP_RETURN, "RANK", for or against, the number of the
 * network, the profile and, if any, the post as 8 bytes. Null when the
 * network has no number or the target is not well formed.
 */
export function voteScript(target: Pick<Target, 'number' | 'profile' | 'post'>, direction: Direction): Uint8Array | null {
    if (typeof target !== 'object' || target === null || (direction !== 'for' && direction !== 'against')) return null;
    const { number, profile, post } = target;
    if (typeof number !== 'number' || !Number.isInteger(number) || number < 0 || number > 255) return null;
    if (typeof profile !== 'string' || !plainText(profile)) return null;
    const script = [OP_RETURN, RANK.length, ...RANK, DIRECTIONS[direction], 1, number, profile.length];
    for (let i = 0; i < profile.length; i++) script.push(profile.charCodeAt(i));
    if (post !== null) {
        const n = readPost(post);
        if (n === null) return null;
        script.push(8);
        for (let shift = 56n; shift >= 0n; shift -= 8n) script.push(Number((n >> shift) & 0xffn));
    }
    return Uint8Array.from(script);
}

/**
 * Read a plain vote. Zero bytes in the profile are left out, as every node
 * does (older apps fill it with them); a display name after the target is
 * not part of it. Null for anything else.
 */
export function readVote(script: Uint8Array): Vote | null {
    if (!(script instanceof Uint8Array)) return null;
    const head = [OP_RETURN, RANK.length, ...RANK];
    if (head.some((b, i) => script[i] !== b)) return null;
    const sign = script[head.length];
    const direction = sign === DIRECTIONS.for ? 'for' : sign === DIRECTIONS.against ? 'against' : null;
    if (direction === null) return null;

    const pushes: Uint8Array[] = [];
    for (let at = head.length + 1; at < script.length;) {
        const size = script[at] ?? 0;
        if (size < 1 || size > 75 || at + 1 + size > script.length || pushes.length === 4) return null;
        pushes.push(script.subarray(at + 1, at + 1 + size));
        at += 1 + size;
    }
    const [network, profileBytes, third, fourth] = pushes;
    if (network?.length !== 1 || profileBytes === undefined) return null;
    const profile = String.fromCharCode(...profileBytes.filter((b) => b !== 0));
    if (!plainText(profile)) return null;

    // Exactly 8 bytes after the profile are a post; anything else is a label.
    const post = third?.length === 8 ? third : undefined;
    if (fourth !== undefined && post === undefined) return null;
    const label = post === undefined ? third : fourth;
    if (label !== undefined && (label.length > LABEL_MAX || label.includes(0))) return null;
    return { direction, number: network[0] ?? 0, profile, post: post === undefined ? null : post.reduce((n, b) => (n << 8n) | BigInt(b), 0n).toString() };
}

/**
 * The target of a vote read from the chain; null when no kind fits it. Two
 * kinds never fit one vote: such a definition does not load. Whoever wrote
 * the vote may have used a link with a false name, so the target claims all
 * that any address of its kind may claim.
 */
export function targetOfVote(definitions: Definitions, vote: Pick<Vote, 'number' | 'profile' | 'post'>): Target | null {
    const { byNumber } = tables(definitions);
    const net = typeof vote === 'object' && vote !== null ? byNumber.get(vote.number) : undefined;
    if (net === undefined) return null;
    const { profile, post } = vote;
    const form = [...net.forms.values()].find((f) => partsOfTarget(f, profile, post) !== null);
    if (form === undefined) return null;
    const claimed = CLAIMED.filter((c) => net.targets.some((t) => t.form === form && t.claimed.includes(c)));
    return { network: net.info.id, number: net.info.number, kind: form.kind, profile, post, claimed };
}

export function toHex(bytes: Uint8Array): string {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The bytes of a hex text, or null when it is not one. */
export function fromHex(hex: string): Uint8Array | null {
    if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) return null;
    return Uint8Array.from({ length: hex.length / 2 }, (_, i) => parseInt(hex.slice(2 * i, 2 * i + 2), 16));
}
