// Functions never read `data/`.
//
// `data/` is public content: the build copies it to dist/ for the browser (Resources page). A
// function that reads it would couple server behavior to files anyone can see, and the settings,
// store list and divisors belong in Blobs settings (docs/06 §4, ADR 0001). Sample data lives in
// tests/fixtures and is loaded only into local or dev stores, never into data/.
//
// Owner: Quinn. Related: docs/10-build-plan.md §0 ("sample data ... only into local or dev stores").
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

// ---- scanner (pure, tested below) ----------------------------------------------------------

const DATA_SEGMENT = /(^|[\\/])data([\\/]|$)/;

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

/** Returns a short description of every place the source imports or reads from a `data/` path. */
function findDataReads(source: string): string[] {
  const src = stripComments(source);
  const found: string[] = [];

  // 1. import / export ... from 'x', import 'x', import('x'), require('x')
  const specifiers = [
    ...src.matchAll(/\b(?:import|export)\b[^'"`;]*?\bfrom\s*['"`]([^'"`]+)['"`]/g),
    ...src.matchAll(/\bimport\s*['"`]([^'"`]+)['"`]/g),
    ...src.matchAll(/\b(?:import|require)\s*\(\s*['"`]([^'"`]+)['"`]/g),
  ].map((m) => m[1]!);
  for (const spec of specifiers) {
    const local = spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('data/');
    if (local && DATA_SEGMENT.test(spec)) found.push(`import of ${spec}`);
  }

  // 2. file or URL calls that name a data/ path in a string argument
  const call =
    /(?<!Promise\.)\b(readFile|readFileSync|readdir|readdirSync|createReadStream|existsSync|statSync|stat|access|open|openSync|URL|join|resolve|fetch)\s*\(((?:[^()]|\([^()]*\)){0,400})\)/g;
  for (const m of src.matchAll(call)) {
    const fn = m[1]!;
    for (const lit of m[2]!.matchAll(/(['"`])((?:\\.|(?!\1).)*)\1/g)) {
      const value = lit[2]!;
      const pathOp = fn === 'join' || fn === 'resolve';
      if (DATA_SEGMENT.test(value) || (pathOp && value === 'data')) found.push(`${fn}(... '${value}' ...)`);
    }
  }
  return found;
}

// ---- the scanner proves itself ---------------------------------------------------------------

describe('findDataReads (the scanner)', () => {
  const bad: Array<[string, string]> = [
    ['static import', `import resources from '../../../data/resources.json' with { type: 'json' };`],
    ['relative import', `import x from '../data/x.json';`],
    ['export from', `export { y } from "../../data/y.mjs";`],
    ['dynamic import', `const r = await import('../../data/resources.json');`],
    ['require', `const r = require('../data/r.json');`],
    ['readFile with a path', `const t = await readFile('data/resources.json', 'utf8');`],
    ['readFileSync with URL', `readFileSync(new URL('../../data/r.json', import.meta.url));`],
    ['path.join with a data segment', `const p = path.join(root, 'data', 'r.json');`],
    ['resolve with data/', `resolve(process.cwd(), 'data/resources.json')`],
    ['fetch of the public copy from a function', "await fetch(`${origin}/data/resources.json`)"],
    ['multi-line join', `join(\n  root,\n  'data',\n  'x.json',\n)`],
  ];
  for (const [name, code] of bad) {
    it(`flags: ${name}`, () => expect(findDataReads(code)).not.toEqual([]));
  }

  const fine: Array<[string, string]> = [
    ['no data path', `import { openStore } from './_lib/blobs.ts'; const a = [1].join(',');`],
    ['a regex about data/ (path policy)', `const rules = [new RegExp(\`^data/\${SEG}\\\\.json$\`)];`],
    ['a prompt that mentions data/*.json', `const lines = ["docs/**/*.md, data/*.json. Server code is refused."];`],
    ['a comment', `// reads data/resources.json? never.\n/* data/x.json */ const a = 1;`],
    ['Promise.resolve("data")', `return Promise.resolve('data');`],
    ['a package whose name has data in it', `import x from 'some-data/thing';`],
    ['a variable called data', `const data = await res.json(); return json(data);`],
  ];
  for (const [name, code] of fine) {
    it(`allows: ${name}`, () => expect(findDataReads(code)).toEqual([]));
  }
});

// ---- the real tree ---------------------------------------------------------------------------

function walk(dir: string, out: string[] = []): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    if (name === 'node_modules' || name === '_generated' || name === '.netlify') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(m?ts|m?js|cjs)$/.test(name)) out.push(full);
  }
  return out;
}

describe('no function reads data/', () => {
  const files = walk(join(ROOT, 'netlify'));

  it('finds the function sources to scan', () => {
    expect(files.length, 'netlify/ should hold the _lib modules at least').toBeGreaterThan(5);
  });

  it('has no import or file read of data/ under netlify/', () => {
    const problems = files.flatMap((file) =>
      findDataReads(readFileSync(file, 'utf8')).map((what) => `${relative(ROOT, file)}: ${what}`),
    );
    expect(problems, 'functions must not read data/ (settings and stores live in Blobs)').toEqual([]);
  });
});

describe('data/ holds only public content', () => {
  const dir = join(ROOT, 'data');

  function jsonIn(d: string, out: string[] = []): string[] {
    let names: string[];
    try {
      names = readdirSync(d);
    } catch {
      return out;
    }
    for (const n of names) {
      const full = join(d, n);
      if (statSync(full).isDirectory()) jsonIn(full, out);
      else if (n.endsWith('.json')) out.push(full);
    }
    return out;
  }

  // Keys that mean "a price or a sample deal": those must never ship in the public data/ folder.
  const FORBIDDEN_KEYS = new Set(['sample', 'priceCents', 'salePriceCents', 'regularPriceCents', 'vendPriceCents', 'costPerUnitHc', 'checkedAt', 'checked_at']);

  function badKeys(value: unknown, path = '$'): string[] {
    if (Array.isArray(value)) return value.flatMap((v, i) => badKeys(v, `${path}[${i}]`));
    if (value && typeof value === 'object') {
      return Object.entries(value).flatMap(([k, v]) => [
        ...(FORBIDDEN_KEYS.has(k) ? [`${path}.${k}`] : []),
        ...badKeys(v, `${path}.${k}`),
      ]);
    }
    return [];
  }

  it('the checker catches a sample price', () => {
    expect(badKeys({ groups: [{ items: [{ name: 'x', sample: true, priceCents: 1598 }] }] })).toEqual([
      '$.groups[0].items[0].sample',
      '$.groups[0].items[0].priceCents',
    ]);
    expect(badKeys({ title: 'Resources', groups: [{ links: [{ label: 'a', url: 'https://example.com' }] }] })).toEqual([]);
  });

  it('has no sample data, prices or check dates in any data/*.json', () => {
    const problems = jsonIn(dir).flatMap((file) => {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
      return badKeys(parsed).map((p) => `${relative(ROOT, file)} ${p}`);
    });
    expect(problems, 'sample data goes to tests/fixtures and local stores only').toEqual([]);
  });
});
