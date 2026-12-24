/** The first version of a definition and its test cases, to be changed by hand. */
import { loadDefinitions } from '../../resolver-ts/src/index.ts';
import { jsonOf, networkIds, type Tree } from './tree.ts';
import type { Register } from './vectors.ts';

/** The one question the new files leave open: an answer given by default would be a guess. */
export const QUESTION = `Does the site check that the name in a link owns the post? Take a real link,
put another real name in it and open it (CONTRIBUTING.md, step 3). Then add the
answer to the post, in network.json and in vectors.json:

  the same post opens, or the site corrects the name   "claimed": ["profile"]
  the site answers an error                            "claimed": [], "bound": "site_refuses"
  the number is another post under another name        "claimed": [], "bound": "scoped"

("bound" goes in network.json only.) Until then the check fails.`;

const list = (lines: readonly string[]): string => lines.map((l) => `    ${JSON.stringify(l).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}`).join(',\n');

/** The two files; throws, with the reason, when the id or the host cannot be used. */
export function newNetwork(id: string, host: string, known: Tree): { network: string; vectors: string } {
    const register = jsonOf(known, 'register.json') as Register;
    const entry = register.networks.find((n) => n.id === id && n.same_as === undefined);
    if (networkIds(known).includes(id)) throw new Error(`${id} is here already: networks/${id}/`);
    const title = id.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    const network = `{
  "spec": 1,
  "id": ${JSON.stringify(id)},
  "name": ${JSON.stringify(title)},
  "status": ${JSON.stringify(entry?.state ?? 'proposed')},
  "rank": { "name": ${JSON.stringify(entry?.name ?? id)}, "byte": ${entry?.number ?? null}, "named_from": null, "layout": "plain" },
  "hosts": [${JSON.stringify(host)}],
  "vars": {
    "user": { "chars": "A-Za-z0-9_", "min": 1, "max": 30, "case": "lower", "not": ["login", "settings"] },
    "number": { "chars": "0-9", "min": 1, "max": 20, "case": "exact", "codec": "u64" }
  },
  "targets": [
    { "kind": "post", "path": ["{user}", "{number}"], "profile": "{user}", "post": "{number}" },
    { "kind": "profile", "path": ["{user}"], "profile": "{user}", "claimed": [] }
  ],
  "refuse": [
    { "path": ["search"], "more": true, "reason": "not_an_item" }
  ],
  "permalink": {
    "post": "https://${host}/{user}/{number}",
    "profile": "https://${host}/{user}"
  }
}
`;
    // Everything but the open question is checked now, next to the networks that are here.
    const complete = JSON.parse(network) as { targets: object[] };
    Object.assign(complete.targets[0] ?? {}, { claimed: ['profile'] });
    const { errors } = loadDefinitions([complete, ...networkIds(known).map((n) => known.files.get(`networks/${n}/network.json`))]);
    const mine = errors.find((e) => e.index === 0);
    if (mine !== undefined) throw new Error(mine.message);

    const at = `https://${host}`;
    const vectors = `{
  "spec": 1,
  "network": ${JSON.stringify(id)},
  "target": [
    { "address": "${at}/alice/42", "kind": "post", "profile": "alice", "post": "42", "permalink": "${at}/alice/42" },
    { "address": "${at}/alice", "kind": "profile", "profile": "alice", "claimed": [], "permalink": "${at}/alice" }
  ],
  "same": [
    {
      "address": "${at}/alice/42",
      "variants": [
        "${at}/Alice/42",
        "${at}/alice/42/",
        "${at}/alice/42?utm_source=share",
        "${at}/alice/42#x"
      ]
    }
  ],
  "none": [
    { "address": "${at}/search?q=alice", "reason": "not_an_item" },
    { "address": "${at}" },
    { "address": "${at}/login" },
    { "address": "${at}/settings" },
    { "address": "${at}/alice/0" },
    { "address": "${at}/alice/042" },
    { "address": "${at}/alice/abc" },
    { "address": "${at}/alice/42/43" }
  ],
  "forgery": [
${list([
        `http://${host}/alice/42`, `https://${host}@other.example/alice/42`, `https://other.example@${host}/alice/42`, `https://other.example/${host}/alice/42`,
        `https://${host}.other.example/alice/42`, `https://not${host}/alice/42`, `https://${host}./alice/42`, `https://${host}:8443/alice/42`,
        `https://${host.replace('.', '%2e')}/alice/42`, `https://${host}/alice%2F42`, `https://${host}/bob/../alice/42`, `https://${host}//alice/42`,
        `https://${host}\\alice\\42`, `https://${host}/al\u0456ce/42`, `${host}/alice/42`,
    ])}
  ],
  "short_link": [
    "https://bit.ly/AbCdEf"
  ],
  "not_the_same": [
    ["${at}/alice/42", "${at}/alice"],
    ["${at}/alice/42", "${at}/alice/43"]
  ]
}
`;
    return { network, vectors };
}
