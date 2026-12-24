/**
 * npm run new-network -- <id> <host>
 *   Starts networks/<id>/ with a definition and test cases for the most
 *   common shape, https://<host>/<name>/<number>. Change both to match the
 *   network; the check says what is missing.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { newNetwork, QUESTION } from './lib/new-network.ts';
import { readTree } from './lib/tree.ts';

const root = new URL('../', import.meta.url);
try {
    const [id, host, ...more] = process.argv.slice(2);
    if (id === undefined || host === undefined || more.length > 0) throw new Error('usage: npm run new-network -- <id> <host>, for example: npm run new-network -- example www.example.com');
    const files = newNetwork(id, host, readTree(root));
    const folder = new URL(`networks/${id}/`, root);
    mkdirSync(folder); // fails when it exists
    for (const [name, text] of Object.entries(files)) writeFileSync(new URL(`${name}.json`, folder), text, { flag: 'wx' });
    console.log(`Written: networks/${id}/network.json and networks/${id}/vectors.json

They describe https://${host}/<name>/<number>. Change them to match the
network: the brand name, the hosts, the parts, the addresses, the test cases.
Every field is explained in spec/DEFINITION.md.

One question is open. ${QUESTION}

Next: npm run register, then npm run networks (quick) or npm run check (all).`);
} catch (e) {
    console.error((e as Error).message);
    process.exitCode = 2;
}
