/**
 * npm run register: bring register.json up to date with the definitions
 * (hosts, new networks without a number) and write REGISTER.md from it.
 */
import { writeFileSync } from 'node:fs';
import { newRegister } from './lib/check-tree.ts';
import { readTree } from './lib/tree.ts';

const root = new URL('../', import.meta.url);
try {
    for (const [name, text] of Object.entries(newRegister(readTree(root)))) writeFileSync(new URL(name, root), text);
    console.log('register.json and REGISTER.md written');
} catch (e) {
    console.error((e as Error).message);
    process.exitCode = 2;
}
