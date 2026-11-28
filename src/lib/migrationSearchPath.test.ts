// Guard: pgcrypto and uuid-ossp are installed in the "extensions" schema. A function that pins its own
// `SET search_path` without "extensions" and calls one of their functions unqualified (crypt(),
// gen_salt(), gen_random_bytes(), digest(), hmac(), uuid_generate_v4(), ...) installs without error and
// then fails the first time it runs: `function gen_random_bytes(integer) does not exist`. That is what
// happened to admin_regenerate_contact_voice_pin and verify_contact_voice_password on a fresh project.
// Fix such a function by adding 'extensions' to its search_path (or by calling extensions.crypt(...)).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..');
const migrations = readdirSync(join(ROOT, 'supabase/migrations'))
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(join(ROOT, 'supabase/migrations', f), 'utf8'))
  .join('\n');

const EXTENSION_CALL =
  /(?<![.\w])(gen_random_bytes|gen_salt|crypt|digest|hmac|pgp_sym_encrypt|pgp_sym_decrypt|pgp_pub_encrypt|pgp_pub_decrypt|uuid_generate_v\d+)\s*\(/;

interface FunctionDef {
  name: string;
  searchPath: string | null;
  body: string;
}

/** Every CREATE [OR REPLACE] FUNCTION: its name, its pinned search_path (if any) and its body. */
function parseFunctions(sql: string): FunctionDef[] {
  const out: FunctionDef[] = [];
  for (const m of sql.matchAll(/CREATE (?:OR REPLACE )?FUNCTION\s+([\w."]+)\s*\(/gi)) {
    const rest = sql.slice(m.index!);
    const opener = /\sAS\s+(\$[A-Za-z0-9_]*\$)/i.exec(rest);
    if (!opener) continue; // not a dollar-quoted body (e.g. a LANGUAGE sql one-liner in quotes)
    const header = rest.slice(0, opener.index);
    const bodyStart = opener.index + opener[0].length;
    const bodyEnd = rest.indexOf(opener[1], bodyStart);
    if (bodyEnd < 0) continue;
    const sp = /SET\s+search_path\s*(?:TO|=)\s*([^\n]+)/i.exec(header);
    out.push({ name: m[1], searchPath: sp ? sp[1] : null, body: rest.slice(bodyStart, bodyEnd) });
  }
  return out;
}

const fns = parseFunctions(migrations);

describe('migrations: extension functions vs pinned search_path', () => {
  it('scans a realistic number of functions (the parser is not silently skipping them)', () => {
    expect(fns.length).toBeGreaterThan(300);
    expect(fns.filter((f) => f.searchPath !== null).length).toBeGreaterThan(100);
  });

  it('no function pins a search_path without "extensions" while calling pgcrypto or uuid-ossp unqualified', () => {
    const offenders = fns
      .filter((f) => f.searchPath !== null && !/extensions/i.test(f.searchPath))
      .filter((f) => EXTENSION_CALL.test(f.body))
      .map((f) => `${f.name} (search_path ${f.searchPath!.trim()})`);
    expect(offenders, 'add \'extensions\' to these functions\' search_path').toEqual([]);
  });

  it('the voice PIN functions keep working: their search_path includes extensions', () => {
    for (const name of ['admin_regenerate_contact_voice_pin', 'verify_contact_voice_password']) {
      const f = fns.find((x) => x.name.endsWith(name));
      expect(f, `${name} not found`).toBeDefined();
      expect(f!.searchPath).toMatch(/extensions/);
    }
  });
});
