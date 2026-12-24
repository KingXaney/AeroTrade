// A game's id is tested in one place: the rules table (lib/poker-night/games.ts), which is keyed by
// them. Everything else under lib/poker-night and components/poker-night reads the property it
// depends on — a game's limit, how its hand is made, the boards it runs, its extra step, its card
// counts — and never the id, so a new game is a row of the table and not a hunt for every `=== 'plo'`.
//
// This guard reads that source — every .ts and .tsx but the table itself and the tests — as the
// compiler parses it, and fails where an id (a string of config.VARIANTS) is tested:
//
// - an operand of ===, !==, == or != (`variant === 'plo'`), or one game's row there
//   (`hole.length === HOLE_CARDS['triple-t']`, `GAMES.plo.dealt`);
// - a `case` label (`case 'holdem':`);
// - what includes, indexOf or has is asked for, or a list written out in front of one
//   (`['plo', 'chicken'].includes(variant)`);
// - anywhere in the test of a ternary or an `if` (`variant.startsWith('plo') ? … : …`).
//
// An id as data stays legal: a value (`variant: 'holdem'`), a list (`VARIANTS`), a key of an object
// (`{plo: …}`, a table keyed by ids) or a type (`Exclude<Variant, 'holdem'>`). The matcher is
// tried on lines of each kind below, so a change to it that stops it biting fails here first.

import {describe, expect, it} from 'vitest';
import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import {join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import {VARIANTS} from '@/lib/poker-night/config';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const posix = (path: string) => path.replace(/\\/g, '/');

const GUARDED = ['lib/poker-night', 'components/poker-night'];
const TABLE = 'lib/poker-night/games.ts';

// Every .ts and .tsx under a folder, the tests' own folders aside.
const sourcesUnder = (dir: string): string[] => {
    const full = join(root, dir);
    if (!existsSync(full)) return [];
    return readdirSync(full).flatMap((entry) => {
        const path = join(full, entry);
        if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : sourcesUnder(posix(relative(root, path)));
        return /\.(ts|tsx)$/.test(entry) ? [posix(relative(root, path))] : [];
    });
};

const IDS: ReadonlySet<string> = new Set(VARIANTS);

type Found = {line: number; what: string; code: string};

// An expression without the brackets, casts and `!` round it.
const bare = (node: ts.Expression): ts.Expression => {
    let inner = node;
    while (
        ts.isParenthesizedExpression(inner) || ts.isAsExpression(inner) || ts.isSatisfiesExpression(inner)
        || ts.isNonNullExpression(inner) || ts.isTypeAssertionExpression(inner)
    ) inner = inner.expression;
    return inner;
};

const isId = (node: ts.Node): boolean => (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && IDS.has(node.text);

// One game's row read by its id — TABLE['plo'], TABLE.plo — or anything read off it.
const isRowRead = (node: ts.Expression): boolean => {
    const inner = bare(node);
    if (ts.isElementAccessExpression(inner)) return isId(bare(inner.argumentExpression)) || isRowRead(inner.expression);
    if (ts.isPropertyAccessExpression(inner)) return IDS.has(inner.name.text) || isRowRead(inner.expression);
    return false;
};

const EQUALITY = new Set([
    ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken,
    ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken,
]);
const MEMBERSHIP = new Set(['includes', 'indexOf', 'has']);

// A list of ids written out: ['plo', 'chicken'], or a Set made of one.
const isIdList = (node: ts.Expression): boolean => {
    const inner = bare(node);
    if (ts.isArrayLiteralExpression(inner)) return inner.elements.some((element) => isId(bare(element)));
    if (ts.isNewExpression(inner)) return (inner.arguments ?? []).some(isIdList);
    return false;
};

// Every id written inside an expression.
const idsIn = (node: ts.Node): ts.Node[] => {
    const out: ts.Node[] = [];
    const visit = (inner: ts.Node): void => {
        if (isId(inner)) out.push(inner);
        ts.forEachChild(inner, visit);
    };
    visit(node);
    return out;
};

// The ids in a test's expression: every one but those inside an object written out there (a table
// keyed by ids, a config with its game) or inside a type.
const idsInTest = (test: ts.Node): ts.Node[] => {
    const out: ts.Node[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isTypeNode(node) || ts.isObjectLiteralExpression(node)) return;
        if (isId(node)) out.push(node);
        ts.forEachChild(node, visit);
    };
    visit(test);
    return out;
};

// Where a source tests a game's id: the line, what kind of test, and the line's own text. Each id
// is counted once, by the closest name for what is done with it: a comparison, a case or a list
// asked for a member first, then whatever else sits in the test of a ternary or an `if`.
const idTests = (text: string, file = 'sample.tsx'): Found[] => {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const lines = text.split('\n');
    const found: Found[] = [];
    const counted = new Set<number>();
    const report = (node: ts.Node, what: string): void => {
        const ids = idsIn(node);
        // A row read by a dotted name (GAMES.plo) has no string of its own: it is counted by where it starts.
        const marks = (ids.length > 0 ? ids : [node]).map((at) => at.getStart(source));
        if (marks.every((mark) => counted.has(mark))) return;
        for (const mark of marks) counted.add(mark);
        const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line;
        found.push({line: line + 1, what, code: lines[line].trim()});
    };
    const each = (visit: (node: ts.Node) => void): void => {
        const walk = (node: ts.Node): void => {
            visit(node);
            ts.forEachChild(node, walk);
        };
        walk(source);
    };
    each((node) => {
        if (ts.isBinaryExpression(node) && EQUALITY.has(node.operatorToken.kind)) {
            for (const side of [node.left, node.right]) {
                if (isId(bare(side))) report(bare(side), 'an id compared');
                else if (isRowRead(side)) report(side, 'one game\'s row compared');
            }
        }
        if (ts.isCaseClause(node) && (isId(bare(node.expression)) || isRowRead(node.expression))) report(node.expression, 'an id as a case');
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && MEMBERSHIP.has(node.expression.name.text)) {
            for (const argument of node.arguments) if (isId(bare(argument))) report(bare(argument), `an id asked of ${node.expression.name.text}`);
            if (isIdList(node.expression.expression)) report(node.expression.expression, `a list of ids before ${node.expression.name.text}`);
        }
    });
    each((node) => {
        if (ts.isConditionalExpression(node)) for (const id of idsInTest(node.condition)) report(id, 'an id in a ternary\'s test');
        if (ts.isIfStatement(node)) for (const id of idsInTest(node.expression)) report(id, 'an id in an if\'s test');
    });
    return found.sort((a, b) => a.line - b.line);
};

const read = (file: string): string => readFileSync(join(root, file), 'utf8');
const idTestsIn = (file: string): string[] => idTests(read(file), file).map((f) => `${file}:${f.line} ${f.what}: ${f.code}`);

describe('the matcher', () => {
    it('is built from the ids a state may name', () => {
        expect([...IDS]).toEqual([...VARIANTS]);
        expect(IDS.size).toBeGreaterThanOrEqual(4);
        for (const id of ['holdem', 'plo', 'triple-t', 'chicken']) expect(IDS.has(id), id).toBe(true);
    });

    it('catches an id wherever code branches on it', () => {
        const caught: [line: string, what: string][] = [
            ['if (variant === \'plo\') deal();', 'an id compared'],
            ['const kept = hand.variant !== "triple-t";', 'an id compared'],
            ['const loose = v == \'chicken\';', 'an id compared'],
            ['const looser = v == "chicken";', 'an id compared'],
            ['const other = \'holdem\' != v;', 'an id compared'],
            ['const boards = (variant as string) === (\'plo\' as string) ? config.boards : 1;', 'an id compared'],
            ['const block = <div>{game.id === \'plo\' && <PloExample/>}</div>;', 'an id compared'],
            ['const limit = (v: Variant): BettingLimit => (v === `plo` ? \'pot-limit\' : \'no-limit\');', 'an id compared'],
            ['const pending = p.hole.length === HOLE_CARDS[\'triple-t\'];', 'one game\'s row compared'],
            ['const four = GAMES.plo.dealt === hole.length;', 'one game\'s row compared'],
            ['switch (config.variant) { case \'holdem\': return 2; default: return 4; }', 'an id as a case'],
            ['const pot = [\'plo\', \'chicken\'].includes(variant);', 'a list of ids before includes'],
            ['const at = ([\'plo\'] as readonly string[]).indexOf(variant);', 'a list of ids before indexOf'],
            ['const pot = new Set([\'plo\', \'chicken\']).has(variant);', 'a list of ids before has'],
            ['const open = ENABLED.variants.includes(\'chicken\');', 'an id asked of includes'],
            ['const at = VARIANTS.indexOf("triple-t");', 'an id asked of indexOf'],
            ['const limit = variant.startsWith(\'plo\') ? \'pot-limit\' : \'no-limit\';', 'an id in a ternary\'s test'],
            ['const cards = isGame(variant, \'triple-t\') ? 3 : 2;', 'an id in a ternary\'s test'],
            ['if (isGame(variant, \'chicken\')) deal();', 'an id in an if\'s test'],
        ];
        for (const [line, what] of caught) expect(idTests(line).map((f) => f.what), line).toEqual([what]);
    });

    it('allows an id as data: a value, a list, a key, a type', () => {
        const allowed = [
            'export const VARIANTS = [\'holdem\', \'plo\', \'triple-t\', \'chicken\'] as const;',
            'export const DEFAULT_CONFIG = {seats: 8, variant: \'holdem\', boards: 1};',
            'export const GAMES = {holdem: {dealt: 2}, plo: {dealt: 4}, \'triple-t\': {dealt: 3}, chicken: {dealt: 4}};',
            'const MOST_BOARDS = {holdem: 1, plo: 3, \'triple-t\': 1} as const; const fits = c.boards <= MOST_BOARDS[c.variant];',
            'const LABEL: Record<Exclude<Variant, \'holdem\'>, string> = {plo: \'a\', \'triple-t\': \'b\', chicken: \'c\'};',
            'const others = GAME_CHOICES.filter((variant): variant is Exclude<Variant, \'holdem\'> => variant !== DEFAULT_CONFIG.variant);',
            'const variantOf = (value: unknown): Variant => ((VARIANTS as readonly unknown[]).includes(value) ? value as Variant : \'holdem\');',
            'const open = enabled.variants.includes(c.variant) && GAME_CHOICES.indexOf(variant) >= 0;',
            'const pot = GAMES[variant].limit === \'pot-limit\';',
            'const here = GUIDE_GAMES.find((game) => game.id === variant);',
            'const changed = mode.variant !== previous.variant;',
            'if (boards > 1 && offersBoards(variant)) say(boards);',
            'const issue = boardsFor(c.variant, c.boards) !== c.boards ? \'plo-only\' : null;',
            'const anchor = term === \'texas-holdem\' ? \'#texas-holdem\' : \'#top\';',
            'const button = <ActionButton data-quick-start="holdem" variant="strong"/>;',
            'const next = ok ? checkConfig({...config, variant: \'holdem\'}) : null;',
            'if (!checkConfig({...config, variant: \'holdem\'}).ok) refuse();',
            'const cards = ({holdem: 2, plo: 4} as Record<string, number>)[variant] ? 1 : 0;',
            'const start = () => createPokerNight({config: {variant: \'plo\'}});',
            'const text = `the game is plo, not ${other}`;',
            '// if (variant === \'plo\') in a comment is no code',
            '/* case \'holdem\': nor is this */ const one = 1;',
        ];
        for (const line of allowed) expect(idTests(line), line).toEqual([]);
    });

    it('says where: the line, the kind of test and the code, each test once', () => {
        const sample = [
            'export const limitOf = (v: Variant) =>',
            '    (v === \'plo\' ? \'pot-limit\' : \'no-limit\');',
            '',
            'const game = {variant: \'chicken\'};',
            'if (game.variant !== \'holdem\' && [\'plo\'].includes(game.variant)) deal();',
        ].join('\n');
        expect(idTests(sample, 'sample.ts')).toEqual([
            {line: 2, what: 'an id compared', code: '(v === \'plo\' ? \'pot-limit\' : \'no-limit\');'},
            {line: 5, what: 'an id compared', code: 'if (game.variant !== \'holdem\' && [\'plo\'].includes(game.variant)) deal();'},
            {line: 5, what: 'a list of ids before includes', code: 'if (game.variant !== \'holdem\' && [\'plo\'].includes(game.variant)) deal();'},
        ]);
    });
});

describe('poker night\'s source', () => {
    const files = GUARDED.flatMap(sourcesUnder).filter((file) => file !== TABLE);

    it('is read whole: both folders, every .ts and .tsx but the table and the tests', () => {
        expect(existsSync(join(root, TABLE))).toBe(true);
        expect(files).not.toContain(TABLE);
        expect(files.some((file) => file.includes('__tests__'))).toBe(false);
        expect(files).toEqual(expect.arrayContaining([
            'lib/poker-night/config.ts', 'lib/poker-night/variants.ts', 'lib/poker-night/engine.ts', 'lib/poker-night/migrate.ts',
            'lib/poker-night/lobby.ts', 'lib/poker-night/overlays.ts', 'lib/poker-night/dock.ts', 'lib/poker-night/hands-guide.ts',
            'components/poker-night/Dock.tsx', 'components/poker-night/HandsGuide.tsx', 'components/poker-night/HostDrawer.tsx',
            'components/poker-night/lobby/QuickStart.tsx', 'components/poker-night/lobby/CreateTableForm.tsx',
        ]));
        expect(files.filter((file) => file.startsWith('lib/')).length).toBeGreaterThan(50);
        expect(files.filter((file) => file.startsWith('components/')).length).toBeGreaterThan(50);
    });

    it('tests no game\'s id: every one of them reads the rules table', () => {
        expect(files.flatMap(idTestsIn)).toEqual([]);
    });

    it('keeps the table itself to data: every id is a key of it, and none is tested there either', () => {
        expect(idTestsIn(TABLE)).toEqual([]);
        const table = ts.createSourceFile(TABLE, read(TABLE), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
        // It reads nothing at run time, so the config — and through it everything — may read it.
        const imports = table.statements.filter(ts.isImportDeclaration);
        expect(imports.every((statement) => statement.importClause?.isTypeOnly === true)).toBe(true);
    });
});
