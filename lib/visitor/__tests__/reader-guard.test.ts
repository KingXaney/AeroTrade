// What keeps a visitor from writing (docs/specs/2026-12-20-take-a-look.md): only pages, layouts and
// the routes named here may ask for the READER, which can be the visitor. Everything else asks who
// is signed in, and to that a visitor is nobody. A new action is closed to visitors by default, and
// this test is what makes opening one a decision.

import {describe, expect, it} from 'vitest';
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
// A reader named in an import of the session module, or the whole module taken under a name.
const READERS = /import\s*\{[^}]*\b(getReader|requireUser|requireUserId|requireOwner)\b[^}]*\}\s*from\s*['"][^'"]*(auth\/|\.\/)session['"]|(\*\s*as\s+\w+\s+from\s*|import\(\s*|require\(\s*|export\s[^;]*from\s*)['"`][^'"`]*(auth\/|\.\/)session['"`]/;

const sources = (dir: string): string[] => readdirSync(join(ROOT, dir), {withFileTypes: true}).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === '__tests__' || entry.name === 'node_modules' ? [] : sources(path);
    return /\.(ts|tsx|js|jsx|mjs)$/.test(entry.name) ? [path] : [];
});
const code = (path: string): string => readFileSync(join(ROOT, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

// Each reads only, or writes nothing but a cookie in the caller's own browser.
const ROUTES = [
    'app/api/accounts/[accountId]/export/route.ts',
    'app/api/accounts/active/route.ts',
    'app/api/agent-world/live/route.ts',
    'app/api/strategies/[slug]/export/route.ts',
];

describe('who may read the visitor', () => {
    const callers = ['app', 'components', 'hooks', 'lib'].flatMap(sources).filter((path) => READERS.test(code(path)));

    it('is pages, layouts and the four routes', () => {
        const others = callers.filter((path) => !/^app\/\((root|office)\)\/(.*\/)?(page|layout)\.tsx$/.test(path));
        expect(others.sort()).toEqual([...ROUTES].sort());
        expect(callers.length).toBeGreaterThan(25);
    });

    it('is never an action: no server action file names a reader, and no page declares an action', () => {
        for (const path of callers) expect(code(path), path).not.toMatch(/['"]use server['"]/);
    });

    // The other way round the readers: naming the visitor itself. Each of these decides what a visitor
    // is shown, or writes the one sample; a new one is a decision made here.
    it('is named by its own files, the pages, and the few places that treat a visitor apart', () => {
        const NAMES = /\b(VISITOR_ID|VISITOR|VISITOR_COOKIE|hasVisitorCookie|isVisiting)\b/;
        const named = ['app', 'components', 'hooks', 'lib'].flatMap(sources).filter((path) => NAMES.test(code(path)) && !path.startsWith('lib/visitor/'));
        expect(named.sort()).toEqual(['lib/actions/appearance.actions.ts', 'lib/actions/stocks.actions.ts', 'lib/auth/session.ts']);
    });

    it('never reaches the model or the broker: both ask who is signed in', () => {
        expect(code('app/api/chat/route.ts')).toMatch(/getCurrentUser\(\)/);
        expect(code('lib/actions/broker.actions.ts')).not.toMatch(READERS);
    });
});
