/** The questions the checks ask a resolver, the same for every language. */
import { fromHex, permalink, readVote, resolve, resolveText, targetOfVote, toHex, voteScript, loadDefinitions, type Direction, type Page, type Resolution, type Target, type TextResolution, type Vote } from '../../resolver-ts/src/index.ts';

export type Item = Pick<Target, 'network' | 'kind' | 'profile' | 'post'>;
export type Question =
    | { ask: 'resolve'; text: string; page?: Partial<Page> }
    | { ask: 'resolveText'; text: string }
    | { ask: 'permalink'; target: Item }
    | { ask: 'voteScript'; target: Pick<Target, 'number' | 'profile' | 'post'>; direction: Direction }
    | { ask: 'readVote'; script: string }
    | { ask: 'targetOfVote'; vote: Pick<Vote, 'number' | 'profile' | 'post'> };
export type Answer = Resolution | TextResolution | Target | Vote | string | null;

/** A resolver: loads the definitions once and answers every question in order. */
export interface Engine {
    readonly name: string;
    answer(definitions: readonly string[], questions: readonly Question[]): Promise<{ refused: number[]; answers: Answer[] }>;
}

export const typescript: Engine = {
    name: 'TypeScript',
    async answer(texts, questions) {
        const { definitions, errors } = loadDefinitions(texts);
        const one = (q: Question): Answer => {
            switch (q.ask) {
                case 'resolve': return resolve(definitions, q.text, q.page as Page | undefined);
                case 'resolveText': return resolveText(definitions, q.text);
                case 'permalink': return permalink(definitions, q.target);
                case 'voteScript': { const s = voteScript(q.target, q.direction); return s && toHex(s); }
                case 'readVote': { const s = fromHex(q.script); return s && readVote(s); }
                case 'targetOfVote': return targetOfVote(definitions, q.vote);
            }
        };
        return { refused: errors.map((e) => e.index), answers: questions.map(one) };
    },
};
