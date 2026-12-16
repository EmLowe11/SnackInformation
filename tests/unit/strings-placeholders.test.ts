// Every t('key') call must pass a value for each {name} in that key's string, so no screen
// can show a raw "{name}". Checks the app (src/strings/en.json) and the Console (src/console/strings.json).
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.js') ? [join(dir, e.name)] : []);
}

const APP = JSON.parse(readFileSync('src/strings/en.json', 'utf8')) as Record<string, string>;
const CONSOLE = JSON.parse(readFileSync('src/console/strings.json', 'utf8')) as Record<string, string>;

function problems(): string[] {
  const out: string[] = [];
  for (const f of files('src')) {
    const table = f.startsWith(join('src', 'console')) ? CONSOLE : APP;
    const src = readFileSync(f, 'utf8');
    const re = /\bt\(\s*(['"])([\w.]+)\1\s*(\)|,\s*\{)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      const str = table[m[2]!];
      if (typeof str !== 'string') continue;
      const needed = [...str.matchAll(/\{(\w+)\}/g)].map((x) => x[1]!);
      if (!needed.length) continue;
      const line = src.slice(0, m.index).split('\n').length;
      if (m[3] === ')') { out.push(`${f}:${line} ${m[2]} needs ${needed.join(', ')}`); continue; }
      // Read the {...} object that follows, balancing braces and parentheses.
      let i = re.lastIndex, depth = 1, body = '';
      while (i < src.length && depth) { const c = src[i++]!; if ('{('.includes(c)) depth++; else if ('})'.includes(c)) depth--; if (depth) body += c; }
      const given = new Set<string>();
      let d = 0, part = '';
      for (const c of body + ',') {
        if ('{(['.includes(c)) d++; else if ('})]'.includes(c)) d--;
        if (c === ',' && d === 0) { const k = part.trim().match(/^(\w+)/); if (k) given.add(k[1]!); part = ''; } else part += c;
      }
      if (given.has('...') || /\.\.\./.test(body)) continue;
      const missing = needed.filter((n) => !given.has(n));
      if (missing.length) out.push(`${f}:${line} ${m[2]} missing ${missing.join(', ')}`);
    }
  }
  return out;
}

describe('strings: no raw {placeholder} can reach a screen', () => {
  it('every t() call passes each value its string needs', () => {
    expect(problems()).toEqual([]);
  });
});
