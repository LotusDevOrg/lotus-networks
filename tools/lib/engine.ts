/** The questions the checks ask a resolver, the same for every language. */
import { asWritten, checkKey, entityKey, entityTarget, fromHex, permalink, readVote, resolve, resolveText, targetOfVote, toHex, voteScript, loadDefinitions, type Direction, type EntityKey, type EntityTarget, type NetworkInfo, type Page, type Resolution, type Target, type TextResolution, type Vote } from '../../resolver-ts/src/index.ts';

export type Item = Pick<Target, 'network' | 'kind' | 'profile' | 'post'>;
export type Question =
    | { ask: 'resolve'; text: string; page?: Partial<Page> }
    | { ask: 'resolveText'; text: string }
    | { ask: 'permalink'; target: Item }
    | { ask: 'asWritten'; target: Target }
    | { ask: 'voteScript'; target: Pick<Target, 'number' | 'profile' | 'post'>; direction: Direction }
    | { ask: 'readVote'; script: string }
    | { ask: 'targetOfVote'; vote: Pick<Vote, 'number' | 'profile' | 'post'> }
    | { ask: 'entityKey'; text: string }
    | { ask: 'checkKey' | 'entityTarget'; key: string };
export type Answer = Resolution | TextResolution | Target | EntityTarget | EntityKey | Vote | string | boolean | null;

/** A resolver: loads the definitions once and answers every question in order. */
export interface Engine {
    readonly name: string;
    answer(definitions: readonly string[], questions: readonly Question[], outside?: readonly string[]): Promise<Answers>;
}
export interface Answers {
    /** The definitions that were left out: the place in the list, and what the message names first. */
    readonly refused: { readonly index: number; readonly at: string }[];
    readonly networks: readonly NetworkInfo[];
    readonly answers: Answer[];
}

/** A message starts with the field it is about, or is one sentence. */
export const refusals = (errors: readonly { index: number; message: string }[]): Answers['refused'] => errors.map(({ index, message }) => ({ index, at: message.split(': ')[0] ?? '' }));

export const typescript: Engine = {
    name: 'TypeScript',
    async answer(texts, questions, outside = []) {
        const { definitions, errors } = loadDefinitions(texts, outside);
        const one = (q: Question): Answer => {
            switch (q.ask) {
                case 'resolve': return resolve(definitions, q.text, q.page as Page | undefined);
                case 'resolveText': return resolveText(definitions, q.text);
                case 'permalink': return permalink(definitions, q.target);
                case 'asWritten': return asWritten(definitions, q.target);
                case 'voteScript': { const s = voteScript(q.target, q.direction); return s && toHex(s); }
                case 'readVote': { const s = fromHex(q.script); return s && readVote(s); }
                case 'targetOfVote': return targetOfVote(definitions, q.vote);
                case 'entityKey': return entityKey(definitions, q.text);
                case 'checkKey': return checkKey(q.key);
                case 'entityTarget': return entityTarget(q.key);
            }
        };
        return { refused: refusals(errors), networks: definitions.networks, answers: questions.map(one) };
    },
};
