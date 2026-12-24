import { readFileSync } from 'node:fs';
import { loadDefinitions, type Definitions } from '../src/index.ts';

type Json = Record<string, unknown>;
const text = readFileSync(new URL('../../conformance/demo.json', import.meta.url), 'utf8');

/** A made-up network that uses every part of the format, with some fields changed. */
export function demo(change: Json = {}): Json {
    return { ...(JSON.parse(text) as Json), ...change };
}

/** Load definitions that must all be accepted. */
export function load(...sources: unknown[]): Definitions {
    const { definitions, errors } = loadDefinitions(sources);
    if (errors.length) throw new Error(JSON.stringify(errors));
    return definitions;
}
