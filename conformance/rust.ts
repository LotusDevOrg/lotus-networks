/** The Rust resolver as an engine of the checks: the program resolver-rs/examples/answer.rs. */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { refusals, type Answers, type Engine } from '../tools/lib/engine.ts';

const cwd = fileURLToPath(new URL('../resolver-rs/', import.meta.url));

function run(program: string, args: string[], input = ''): string {
    const { status, signal, stdout, stderr, error } = spawnSync(program, args, { cwd, input, encoding: 'utf8', maxBuffer: 1 << 30 });
    if (error !== undefined) throw new Error(`${program}: ${error.message}`);
    if (status !== 0) throw new Error(`${program} ${args.join(' ')}: ${signal ?? `exit ${status}`}\n${stderr}`);
    return stdout;
}

/** Builds the program, once; needs cargo. */
export function rust(): Engine {
    const built = run('cargo', ['build', '--release', '--locked', '--quiet', '--example', 'answer', '--message-format=json-render-diagnostics']);
    const program = built.split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as { target?: { name: string }; executable?: string | null }).find((m) => m.target?.name === 'answer')?.executable;
    if (typeof program !== 'string') throw new Error('cargo built no program "answer"');
    return {
        name: 'Rust',
        async answer(definitions, questions, outside = []) {
            const { errors, ...rest } = JSON.parse(run(program, [], JSON.stringify({ definitions, outside, questions }))) as Omit<Answers, 'refused'> & { errors: { index: number; message: string }[] };
            return { refused: refusals(errors), ...rest };
        },
    };
}
