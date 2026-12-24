/** The JSON schemas of spec/, compiled. */
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';

const ajv = new Ajv2020({ allErrors: true, strict: true, verbose: true, allowUnionTypes: true });
const compile = (name: string) => ajv.compile(JSON.parse(readFileSync(new URL(`../../spec/${name}.schema.json`, import.meta.url), 'utf8')) as object);
const schemas = { network: compile('network'), vectors: compile('vectors'), register: compile('register') };

/** What the schema says about a value, one line each. */
export function schemaProblems(schema: keyof typeof schemas, value: unknown): string[] {
    const validate = schemas[schema];
    if (validate(value)) return [];
    return (validate.errors ?? []).map((e) => {
        const detail = 'additionalProperty' in e.params ? ` "${String(e.params['additionalProperty'])}"` : 'allowedValues' in e.params ? `: ${(e.params['allowedValues'] as unknown[]).join(', ')}` : '';
        const meaning = e.keyword === 'pattern' ? (e.parentSchema as { description?: string } | undefined)?.description : undefined;
        return `schema: ${e.instancePath.slice(1).replaceAll('/', '.') || 'the file'} ${e.message ?? 'is not valid'}${detail}${meaning === undefined ? '' : ` (${meaning})`}`;
    });
}
