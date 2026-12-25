// A game's id is tested in one place: the rules table (lib/poker-night/games.ts), which is keyed by
// them. Everything else under lib/poker-night and components/poker-night reads the property it
// depends on — a game's limit, how its hand is made, the boards it runs, its extra step, its card
// counts — and never the id, so a new game is a row of the table and not a hunt for every `=== 'plo'`.
//
// This guard reads that source — every .ts and .tsx but the table itself and the tests — as the
// compiler parses it, and holds it from the other side: the ways to test an id have no end, so it
// lists the places one may be written at all. An id (a string of config.VARIANTS, written as a
// string or as a template with nothing put into it) may stand only as data:
//
// (a) the value or the key of a property in an object written out (`variant: 'holdem'`,
//     `{plo: …}`, `'triple-t': …`);
// (b) an element of one of the lists of ids there are, each told by its file and the name it is
//     declared under — config.ts's VARIANTS and ENABLED (its `variants`), migrate.ts's frozen
//     GAMES_V<n>;
// (c) inside a type (`Exclude<Variant, 'holdem'>`);
// (d) the value of a JSX attribute (`data-quick-start="holdem"`).
//
// Every other id is a finding, named by what is done with it where that can be told — compared
// (===, !==, ==, !=), written as a `case`, asked of includes, indexOf, lastIndexOf, has or get, in
// a list, a Set or a Map written out in front of one of those, in the test of an `if` or a ternary
// — and otherwise 'an id outside data': a constant (`const PLO = 'plo'`), what a helper is handed
// (`isGame(variant, 'plo')`), a default, a fallback (`ok ? value : 'holdem'`), a list or a Set of
// one's own.
//
// Four more are findings, though the id in them stands where it may or is no string at all:
//
// - one game's row read by a dotted name in a comparison or a case (`GAMES.plo.dealt === n`);
// - an object keyed by ids read where it is written, in place of a table with a name: indexed
//   (`({plo: 3})[variant] ?? 1`), asked with `in`, or its keys, values or entries taken
//   (`Object.keys({plo: 1})`) — the shape by which a new game falls silently into another's branch;
// - a regular expression — written out, or a string handed to RegExp — whose source holds an id as
//   a whole word (`/^plo$/`);
// - the type `Partial<Record<Variant, …>>`: a table keyed by games is total, so a new id does not
//   compile without its entry (a tally a game is a Map).
//
// A finding is mended by reading the table, or a constant of the config: there is no list of
// exceptions. The guard reads where an id is written as a string, in two folders, and not what a
// name holds, so four things are past it and review's to hold:
//
// - an id that reaches a test from where it stands as data, or with no string of its own: through
//   a name that holds it (`variant !== DEFAULT_CONFIG.variant`, `V.PLO` of an object, a named
//   table's lookup with a fallback unless it is typed as above, a named list of rows searched with
//   a callback, `GUIDE_GAMES.find((game) => game.id === variant)`); handed on as data (a table to a
//   helper, an id to a component as an attribute); read back off the object it is written in
//   (`[{id: 'plo'}].some((game) => game.id === variant)`); by its place in a list (`VARIANTS[1]`);
//   one game's row or number by a dotted name, or under a name of its own, outside a comparison
//   or a case (`const FOUR = HOLE_CARDS.plo`, `Object.is(rules, GAMES.plo)`);
// - a count standing in for a game: `hole.length === 3`, `boards > 1 ? 4 : 2`,
//   `GAMES[variant].dealt === 3`;
// - a part of an id, or its spelling: `variant.startsWith('triple')`, `variant[0] === 'p'`,
//   `variant.length === 3`, `'pl' + 'o'`, a string that holds several ids, split or searched;
// - everything outside the two folders: the feature's words (lib/learn/copy/poker-night.ts), its
//   routes and pages under app/ and its server action.
//
// The matcher is tried below on lines of each kind — what it catches, what it allows and what is
// past it — so a change that stops it biting, or moves a stated limit, fails here first.

import {describe, expect, it} from 'vitest';
import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import {join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import {ENABLED, VARIANTS} from '@/lib/poker-night/config';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const posix = (path: string) => path.replace(/\\/g, '/');

const GUARDED = ['lib/poker-night', 'components/poker-night'];
const TABLE = 'lib/poker-night/games.ts';
const CONFIG = 'lib/poker-night/config.ts';
const MIGRATE = 'lib/poker-night/migrate.ts';

// The lists of ids there are: the file each is declared in, the name it is declared under at that
// file's top level, and the way from the name to the list (ENABLED is an object: its list is its
// `variants`). A list of ids in any other file, or under any other name, is a finding.
const ID_LISTS: readonly {file: string; name: RegExp; at: readonly string[]}[] = [
    {file: CONFIG, name: /^VARIANTS$/, at: []},
    {file: CONFIG, name: /^ENABLED$/, at: ['variants']},
    {file: MIGRATE, name: /^GAMES_V\d+$/, at: []},
];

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

// The brackets, casts and `!` an expression may wear.
const isWrap = (node: ts.Node): node is ts.ParenthesizedExpression | ts.AsExpression | ts.SatisfiesExpression | ts.NonNullExpression | ts.TypeAssertion =>
    ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)
    || ts.isNonNullExpression(node) || ts.isTypeAssertionExpression(node);

// An expression without them.
const bare = (node: ts.Expression): ts.Expression => {
    let inner = node;
    while (isWrap(inner)) inner = inner.expression;
    return inner;
};

const isText = (node: ts.Node): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
const isId = (node: ts.Node): boolean => isText(node) && IDS.has(node.text);

// Every id written inside a node.
const idsIn = (node: ts.Node): ts.Node[] => {
    const out: ts.Node[] = [];
    const visit = (inner: ts.Node): void => {
        if (isId(inner)) out.push(inner);
        ts.forEachChild(inner, visit);
    };
    visit(node);
    return out;
};

// A call of one of an object's own functions: Object.freeze(…), Object.keys(…).
const callsOn = (node: ts.Node, object: string, names: ReadonlySet<string>): node is ts.CallExpression =>
    ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression)
    && node.expression.expression.text === object && names.has(node.expression.name.text);

// What a name is given, under the brackets, the casts and Object.freeze round it.
const FREEZE = new Set(['freeze']);
const given = (node: ts.Expression): ts.Expression => {
    let inner = bare(node);
    while (callsOn(inner, 'Object', FREEZE) && inner.arguments.length === 1) inner = bare(inner.arguments[0]);
    return inner;
};

// A property's key as text: plo, 'triple-t', ['plo'].
const keyText = (name: ts.PropertyName): string | null => {
    if (ts.isIdentifier(name) || isText(name)) return name.text;
    if (!ts.isComputedPropertyName(name)) return null;
    const inner = bare(name.expression);
    return isText(inner) ? inner.text : null;
};

// The lists of ids a file declares (ID_LISTS): each one's name, and the list where it is written.
const idListsOf = (source: ts.SourceFile, file: string): {name: string; list: ts.ArrayLiteralExpression}[] => {
    const out: {name: string; list: ts.ArrayLiteralExpression}[] = [];
    for (const statement of source.statements) {
        if (!ts.isVariableStatement(statement)) continue;
        for (const declaration of statement.declarationList.declarations) {
            if (!ts.isIdentifier(declaration.name)) continue;
            const name = declaration.name.text;
            for (const known of ID_LISTS) {
                if (known.file !== file || !known.name.test(name)) continue;
                let value: ts.Expression | undefined = declaration.initializer && given(declaration.initializer);
                for (const key of known.at) {
                    const property = value !== undefined && ts.isObjectLiteralExpression(value)
                        ? value.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && keyText(p.name) === key)
                        : undefined;
                    value = property && given(property.initializer);
                }
                if (value !== undefined && ts.isArrayLiteralExpression(value)) out.push({name, list: value});
            }
        }
    }
    return out;
};

type Place = 'property' | 'list' | 'type' | 'attribute';

// Where an id stands when it stands as data — a property's value or key, one of the file's lists
// of ids, a type, a JSX attribute's value — and null anywhere else. The value, the element and the
// attribute are the id itself, under its brackets and casts: one branch of a ternary there is not.
const placeOf = (id: ts.Node, lists: ReadonlySet<ts.Node>): Place | null => {
    for (let up = id.parent; up !== undefined; up = up.parent) {
        // An expression given type arguments is an expression; what is inside the arguments is not.
        if (ts.isTypeNode(up) && !ts.isExpressionWithTypeArguments(up)) return 'type';
    }
    let holder = id.parent;
    while (isWrap(holder)) holder = holder.parent;
    if (ts.isComputedPropertyName(holder)) holder = holder.parent;
    if (ts.isPropertyAssignment(holder)) return 'property';
    if (ts.isJsxExpression(holder)) holder = holder.parent;
    if (ts.isJsxAttribute(holder)) return 'attribute';
    if (ts.isArrayLiteralExpression(holder) && lists.has(holder)) return 'list';
    return null;
};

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
const MEMBERSHIP = new Set(['includes', 'indexOf', 'lastIndexOf', 'has', 'get']);

// A list of ids written out: ['plo', 'chicken'], a Map's entries ([['plo', 3]]), or a Set or a Map
// made of one.
const isIdList = (node: ts.Expression): boolean => {
    const inner = bare(node);
    if (ts.isArrayLiteralExpression(inner)) return inner.elements.some((element) => isId(bare(element)) || isIdList(element));
    if (ts.isNewExpression(inner)) return (inner.arguments ?? []).some(isIdList);
    return false;
};

// An object written out with a game's id among its keys: a table keyed by ids.
const idTable = (node: ts.Expression): ts.ObjectLiteralExpression | null => {
    const inner = bare(node);
    if (!ts.isObjectLiteralExpression(inner)) return null;
    return inner.properties.some((property) => property.name !== undefined && IDS.has(keyText(property.name) ?? '')) ? inner : null;
};

// The table a node reads where it is written: one indexed or dotted into, asked with `in`, or
// handed to Object.keys, values, entries or hasOwn. (Object.freeze keeps a table; it reads none.)
const LISTING = new Set(['keys', 'values', 'entries', 'hasOwn']);
const tableReadAt = (node: ts.Node): ts.ObjectLiteralExpression | null => {
    if (ts.isElementAccessExpression(node) || ts.isPropertyAccessExpression(node)) return idTable(node.expression);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InKeyword) return idTable(node.right);
    if (callsOn(node, 'Object', LISTING) && node.arguments.length > 0) return idTable(node.arguments[0]);
    return null;
};

// The source of a regular expression where one is written: /…/, or a string handed to RegExp.
const patternAt = (node: ts.Node): {at: ts.Node; source: string} | null => {
    if (ts.isRegularExpressionLiteral(node)) return {at: node, source: node.text.slice(1, node.text.lastIndexOf('/'))};
    if ((ts.isNewExpression(node) || ts.isCallExpression(node)) && ts.isIdentifier(node.expression) && node.expression.text === 'RegExp') {
        const first = node.arguments?.[0];
        const text = first === undefined ? undefined : bare(first);
        if (text !== undefined && isText(text)) return {at: text, source: text.text};
    }
    return null;
};

// Whether a pattern holds an id as a whole word: the `plo` of ^(plo|chicken)$, not the `holdem` of
// texas-holdem. An escape (\b, \-) is no letter of a word.
const LETTER = /[\w-]/;
const holdsId = (pattern: string): boolean => {
    const plain = pattern.replace(/\\./g, ' ');
    return [...IDS].some((id) => {
        for (let at = plain.indexOf(id); at >= 0; at = plain.indexOf(id, at + 1)) {
            if (!LETTER.test(plain[at - 1] ?? '') && !LETTER.test(plain[at + id.length] ?? '')) return true;
        }
        return false;
    });
};

// Partial<Record<Variant, …>>: a table keyed by games that need not hold them all.
const typeNamed = (node: ts.Node | undefined, name: string): node is ts.TypeReferenceNode =>
    node !== undefined && ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName) && node.typeName.text === name;
const isPartialByGame = (node: ts.Node): boolean => {
    if (!typeNamed(node, 'Partial')) return false;
    const record = node.typeArguments?.[0];
    return typeNamed(record, 'Record') && typeNamed(record.typeArguments?.[0], 'Variant');
};

const parse = (text: string, file: string): ts.SourceFile =>
    ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

const listsOf = (source: ts.SourceFile, file: string): ReadonlySet<ts.Node> => new Set(idListsOf(source, file).map(({list}) => list));

// Every id a source writes, by where it stands: one of the four places it may, or 'outside'.
const idPlaces = (text: string, file = 'sample.tsx'): (Place | 'outside')[] => {
    const source = parse(text, file);
    const lists = listsOf(source, file);
    return idsIn(source).map((id) => placeOf(id, lists) ?? 'outside');
};

// Where a source writes a game's id other than as data, or reads a table of them in place of the
// rules table: the line, what is done there, and the line's own text. `file` is the path the
// source has in the repo, which tells its lists of ids. Each id is counted once, by the closest
// name for what is done with it: a comparison, a case or a membership asked first, then the test
// of a ternary or an `if` it sits in, then that it is no data at all.
const idTests = (text: string, file = 'sample.tsx'): Found[] => {
    const source = parse(text, file);
    const lines = text.split('\n');
    const lists = listsOf(source, file);
    const outside = (node: ts.Node): ts.Node[] => idsIn(node).filter((id) => placeOf(id, lists) === null);
    const found: Found[] = [];
    const counted = new Set<number>();
    // A finding at `node`, once: it counts the ids inside it — or, where it is about no id's own
    // string (a row read by a dotted name, a table, a pattern, a type), whatever `marks` names.
    const report = (node: ts.Node, what: string, marks: readonly ts.Node[] = idsIn(node)): void => {
        const starts = (marks.length > 0 ? marks : [node]).map((at) => at.getStart(source));
        if (starts.every((start) => counted.has(start))) return;
        for (const start of starts) counted.add(start);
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
            const asked = node.expression.name.text;
            for (const argument of node.arguments) if (isId(bare(argument))) report(bare(argument), `an id asked of ${asked}`);
            if (isIdList(node.expression.expression)) report(node.expression.expression, `a list of ids before ${asked}`);
        }
        const table = tableReadAt(node);
        if (table !== null) report(table, 'a table keyed by ids read where it is written', [table]);
        const pattern = patternAt(node);
        if (pattern !== null && holdsId(pattern.source)) report(pattern.at, 'an id in a regular expression', [pattern.at]);
        if (isPartialByGame(node)) report(node, 'a table that may leave a game out', [node]);
    });
    each((node) => {
        if (ts.isConditionalExpression(node)) for (const id of outside(node.condition)) report(id, 'an id in a ternary\'s test');
        if (ts.isIfStatement(node)) for (const id of outside(node.expression)) report(id, 'an id in an if\'s test');
    });
    for (const id of outside(source)) report(id, 'an id outside data');
    return found.sort((a, b) => a.line - b.line);
};

const read = (file: string): string => readFileSync(join(root, file), 'utf8');
const idTestsIn = (file: string): string[] => idTests(read(file), file).map((f) => `${file}:${f.line} ${f.what}: ${f.code}`);

// A sample: a line of code, then every finding the matcher has for it, in order — and, where the
// line is tried as a file of its own, that file.
type Sample = [code: string, ...what: string[]];
const OUTSIDE = 'an id outside data';
const IN_PLACE = 'a table keyed by ids read where it is written';
const PATTERN = 'an id in a regular expression';
const whats = (code: string, file?: string): string[] => idTests(code, file).map((f) => f.what);

describe('the matcher', () => {
    it('is built from the ids a state may name', () => {
        expect([...IDS]).toEqual([...VARIANTS]);
        expect(IDS.size).toBeGreaterThanOrEqual(4);
        for (const id of ['holdem', 'plo', 'triple-t', 'chicken']) expect(IDS.has(id), id).toBe(true);
    });

    it('catches an id wherever code branches on it, by the closest name for what is done with it', () => {
        const caught: Sample[] = [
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
            ['switch (cards) { case GAMES.plo.dealt: return 4; default: return 2; }', 'an id as a case'],
            ['const pot = [\'plo\', \'chicken\'].includes(variant);', 'a list of ids before includes'],
            ['const at = ([\'plo\'] as readonly string[]).indexOf(variant);', 'a list of ids before indexOf'],
            ['const at = [\'plo\', \'chicken\'].lastIndexOf(variant);', 'a list of ids before lastIndexOf'],
            ['const pot = new Set([\'plo\', \'chicken\']).has(variant);', 'a list of ids before has'],
            ['const pot = new Map([[\'plo\', true], [\'chicken\', true]]).has(variant);', 'a list of ids before has'],
            ['const boards = new Map<string, number>([[\'plo\', 3]]).get(variant) ?? 1;', 'a list of ids before get'],
            ['const open = ENABLED.variants.includes(\'chicken\');', 'an id asked of includes'],
            ['const at = VARIANTS.indexOf("triple-t");', 'an id asked of indexOf'],
            ['const at = VARIANTS.lastIndexOf(\'plo\');', 'an id asked of lastIndexOf'],
            ['const pot = potGames.has(\'chicken\');', 'an id asked of has'],
            ['const boards = MOST.get(\'plo\') ?? 1;', 'an id asked of get'],
            ['const limit = variant.startsWith(\'plo\') ? \'pot-limit\' : \'no-limit\';', 'an id in a ternary\'s test'],
            ['const cards = isGame(variant, \'triple-t\') ? 3 : 2;', 'an id in a ternary\'s test'],
            ['if (isGame(variant, \'chicken\')) deal();', 'an id in an if\'s test'],
        ];
        for (const [line, ...what] of caught) expect(whats(line), line).toEqual(what);
    });

    it('catches every id that is not data: a name, a list or a Set of one\'s own, what a helper is handed, a default, a fallback', () => {
        const caught: Sample[] = [
            // A constant named for a game, however it is then compared.
            ['const PLO = \'plo\'; const pot = variant === PLO;', OUTSIDE],
            ['const PLO: Variant = \'plo\'; if (variant === PLO) cap();', OUTSIDE],
            ['enum Game { Plo = \'plo\' }', OUTSIDE],
            // A list, a Set or a Map of ids under a name of its own: only the lists there are hold ids.
            ['const POT_LIMIT: readonly Variant[] = [\'plo\', \'chicken\']; const pot = POT_LIMIT.includes(variant);', OUTSIDE, OUTSIDE],
            ['const POT_LIMIT = [\'plo\', \'chicken\'] as const; if ((POT_LIMIT as readonly string[]).includes(variant)) cap();', OUTSIDE, OUTSIDE],
            ['const POT_LIMIT = new Set<Variant>([\'plo\', \'chicken\']); const pot = POT_LIMIT.has(variant);', OUTSIDE, OUTSIDE],
            ['const MOST = new Map<Variant, number>([[\'plo\', 3], [\'chicken\', 3]]); const boards = MOST.get(variant) ?? 1;', OUTSIDE, OUTSIDE],
            ['const open = {variants: [\'holdem\', \'plo\'], boards: 3};', OUTSIDE, OUTSIDE],
            // A list written out and searched with a callback.
            ['const pot = [\'plo\', \'chicken\'].some((id) => id == variant);', OUTSIDE, OUTSIDE],
            ['const pot = [\'plo\', \'chicken\'].find((id) => same(id, variant)) !== undefined;', OUTSIDE, OUTSIDE],
            ['const at = [\'plo\', \'chicken\'].findIndex((id) => same(id, variant));', OUTSIDE, OUTSIDE],
            // A helper handed the id, wherever its answer goes.
            ['const pot = isGame(variant, \'plo\');', OUTSIDE],
            ['const cap = isGame(variant, \'plo\') && pot;', OUTSIDE],
            ['const pot = isGame(variant, \'plo\') || isGame(variant, \'chicken\');', OUTSIDE, OUTSIDE],
            ['const cards = (isGame(variant, \'plo\') && 4) || 2;', OUTSIDE],
            ['const four = games.filter((game) => isGame(game, \'plo\'));', OUTSIDE],
            ['const block = <div>{isGame(variant, \'plo\') && <PloExample/>}</div>;', OUTSIDE],
            ['const run = () => { while (isGame(variant, \'plo\')) step(); };', OUTSIDE],
            ['const pot = Object.is(variant, \'plo\');', OUTSIDE],
            ['const pot = variant.startsWith(\'plo\');', OUTSIDE],
            ['const pot = variant.localeCompare(\'plo\') === 0;', OUTSIDE],
            // A default and a fallback: the game a table falls to is the config's to name.
            ['const deal = (variant: Variant = \'holdem\') => start(variant);', OUTSIDE],
            ['const {variant = \'holdem\'} = config;', OUTSIDE],
            ['const game = ok ? value : \'holdem\';', OUTSIDE],
            ['const game = stored.variant ?? \'holdem\';', OUTSIDE],
            ['const first = (): Variant => \'holdem\';', OUTSIDE],
            ['const variantOf = (value: unknown): Variant => ((VARIANTS as readonly unknown[]).includes(value) ? value as Variant : \'holdem\');', OUTSIDE],
            // A property's value and a JSX attribute's are the id itself, not a choice between two.
            ['const config = {...DEFAULT_CONFIG, variant: pot ? \'plo\' : \'holdem\'};', OUTSIDE, OUTSIDE],
            ['const table = <Table game={pot ? \'plo\' : \'holdem\'}/>;', OUTSIDE, OUTSIDE],
            ['const four = HOLE_CARDS[\'plo\'];', OUTSIDE],
        ];
        for (const [line, ...what] of caught) expect(whats(line), line).toEqual(what);
    });

    it('catches a table of ids read in place, an id in a pattern and a table that may leave a game out', () => {
        const caught: Sample[] = [
            // An object keyed by ids, read where it is written: a test of the id with no name to find.
            ['const cards = ({holdem: 2, plo: 4} as Record<string, number>)[variant] ? 1 : 0;', IN_PLACE],
            ['const boards = ({plo: 3})[variant] ?? 1;', IN_PLACE],
            ['const pot = ({plo: true, chicken: true} as Record<string, boolean>)[variant] === true;', IN_PLACE],
            ['const cards = variant === undefined ? 2 : ({holdem: 2, \'triple-t\': 3} as Record<string, number>)[variant] ?? 4;', IN_PLACE],
            ['const pot = variant in {plo: 1, chicken: 1};', IN_PLACE],
            ['const pot = Object.keys({plo: 1, chicken: 1}).includes(variant);', IN_PLACE],
            ['const pot = Object.hasOwn({plo: 1, chicken: 1}, variant);', IN_PLACE],
            ['const pot = ({plo: 1, chicken: 1}).hasOwnProperty(variant);', IN_PLACE],
            // A regular expression that spells an id out.
            ['if (/^plo$/.test(variant)) cap();', PATTERN],
            ['const pot = /^(plo|chicken)$/.test(variant);', PATTERN],
            ['const pot = variant.match(/plo|chicken/) ? \'pot-limit\' : \'no-limit\';', PATTERN],
            ['const pot = /\\bplo\\b/i.test(variant);', PATTERN],
            ['const three = /^triple-t$/.test(variant);', PATTERN],
            ['const pot = new RegExp(\'^(plo|chicken)$\').test(variant);', PATTERN],
            ['const pot = RegExp(`^plo$`).test(variant);', PATTERN],
            ['const pot = new RegExp(\'plo\').test(variant);', PATTERN],
            // A table keyed by games is total: one typed to leave a game out lets a new id compile into its fallback.
            ['const LIMITS: Partial<Record<Variant, string>> = {plo: \'pot-limit\'}; const limit = LIMITS[variant] ?? \'no-limit\';', 'a table that may leave a game out'],
            ['const boards = ({plo: 3} as Partial<Record<Variant, number>>)[variant] ?? 1;', IN_PLACE, 'a table that may leave a game out'],
        ];
        for (const [line, ...what] of caught) expect(whats(line), line).toEqual(what);
    });

    it('allows an id as data: a property\'s value or key, a type, a JSX attribute', () => {
        const allowed = [
            // (a) the value or the key of a property in an object written out.
            'export const DEFAULT_CONFIG = {seats: 8, variant: \'holdem\', boards: 1};',
            'export const GAMES = {holdem: {dealt: 2}, plo: {dealt: 4}, \'triple-t\': {dealt: 3}, chicken: {dealt: 4}};',
            'const MOST_BOARDS = {holdem: 1, plo: 3, \'triple-t\': 1} as const; const fits = c.boards <= MOST_BOARDS[c.variant];',
            'const GUIDE_ROWS = [{id: \'holdem\', term: \'texas-holdem\', anchor: \'texas-holdem\'}, {id: \'plo\', term: \'omaha\', anchor: \'plo\'}] as const;',
            'const hand = {no: 1, variant: (\'holdem\' as Variant), boards: [[]]};',
            'const labels = {[\'plo\']: \'a\', [`chicken`]: \'b\'};',
            'const next = ok ? checkConfig({...config, variant: \'holdem\'}) : null;',
            'if (!checkConfig({...config, variant: \'holdem\'}).ok) refuse();',
            'const start = () => createPokerNight({config: {variant: \'plo\'}});',
            'const table = <Table config={{...config, variant: \'plo\'}}/>;',
            'export const FROZEN = Object.freeze({holdem: 2, plo: 4, \'triple-t\': 3});',
            // (c) inside a type.
            'const LABEL: Record<Exclude<Variant, \'holdem\'>, string> = {plo: \'a\', \'triple-t\': \'b\', chicken: \'c\'};',
            'type PotGame = Extract<Variant, \'plo\' | \'chicken\'>;',
            'const isOther = (variant: Variant): variant is Exclude<Variant, \'holdem\'> => OTHERS.includes(variant);',
            'type Dealt = (typeof GAMES)[\'triple-t\'][\'dealt\'];',
            // (d) the value of a JSX attribute.
            'const button = <ActionButton data-quick-start="holdem" variant="strong"/>;',
            'const button = <ActionButton data-quick-start={\'plo\'}/>;',
            // And what never was an id: a property read, a word in a sentence, a comment, a pattern
            // that holds an id inside a longer word, a table keyed by something else.
            'const variantOf = (value: unknown): Variant => ((VARIANTS as readonly unknown[]).includes(value) ? value as Variant : DEFAULT_CONFIG.variant);',
            'const open = enabled.variants.includes(c.variant) && GAME_CHOICES.indexOf(variant) >= 0;',
            'const pot = GAMES[variant].limit === \'pot-limit\';',
            'const changed = mode.variant !== previous.variant;',
            'if (boards > 1 && offersBoards(variant)) say(boards);',
            'const issue = boardsFor(c.variant, c.boards) !== c.boards ? \'plo-only\' : null;',
            'const anchor = term === \'texas-holdem\' ? \'#texas-holdem\' : \'#top\';',
            'const text = `the game is plo, not ${other}`;',
            '// if (variant === \'plo\') in a comment is no code',
            '/* case \'holdem\': nor is this */ const one = 1;',
            'const here = /^#(texas-holdem|omaha)$/.test(hash);',
            'const code = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);',
            'const tally: Partial<Record<ThrowId, number>> = {};',
            'const label = ({fold: \'Folded\', check: \'Checked\'} as Record<string, string>)[kind] ?? kind;',
        ];
        for (const line of allowed) expect(idTests(line), line).toEqual([]);
    });

    it('allows a list of ids only where one is declared: the file and the name tell it', () => {
        const variants = 'export const VARIANTS = [\'holdem\', \'plo\', \'triple-t\', \'chicken\'] as const;';
        const enabled = 'export const ENABLED = Object.freeze({variants: Object.freeze([\'holdem\', \'plo\', \'triple-t\'] as Variant[]), boards: 3});';
        const frozen = 'const GAMES_V2 = [\'holdem\', \'plo\', \'triple-t\'] as const;';
        // (b) each in its own file, under its own name — the next frozen version's too.
        expect(idTests(variants, CONFIG)).toEqual([]);
        expect(idTests(enabled, CONFIG)).toEqual([]);
        expect(idTests(frozen, MIGRATE)).toEqual([]);
        expect(idTests(frozen.replace('GAMES_V2', 'GAMES_V3'), MIGRATE)).toEqual([]);
        // The same line in another file is a list of one's own...
        expect(whats(variants, 'lib/poker-night/lobby.ts')).toEqual([OUTSIDE, OUTSIDE, OUTSIDE, OUTSIDE]);
        expect(whats(enabled, MIGRATE)).toEqual([OUTSIDE, OUTSIDE, OUTSIDE]);
        expect(whats(frozen, CONFIG)).toEqual([OUTSIDE, OUTSIDE, OUTSIDE]);
        // ...as is another name in the right file, another list of the same object, or the name
        // declared anywhere but at the file's top level.
        expect(whats('export const POT_GAMES = [\'plo\', \'chicken\'] as const;', CONFIG)).toEqual([OUTSIDE, OUTSIDE]);
        expect(whats('const GAMES_V2_POT = [\'plo\'] as const;', MIGRATE)).toEqual([OUTSIDE]);
        expect(whats('export const ENABLED = {variants: [\'holdem\'], closed: [\'chicken\']};', CONFIG)).toEqual([OUTSIDE]);
        expect(whats('const list = () => { const VARIANTS = [\'holdem\', \'plo\']; return VARIANTS; };', CONFIG)).toEqual([OUTSIDE, OUTSIDE]);
        // A list is held to data like any other place: one tested where it is declared is caught.
        expect(whats('export const VARIANTS = [\'holdem\', \'plo\'].filter((id) => id !== \'plo\');', CONFIG))
            .toEqual(['an id compared', OUTSIDE, OUTSIDE]);
    });

    it('is past these, and the rule file says so: a name that holds an id, a count, a spelling', () => {
        const past = [
            // An id that reaches a test through a name that holds it as data.
            'const others = GAME_CHOICES.filter((variant): variant is Exclude<Variant, \'holdem\'> => variant !== DEFAULT_CONFIG.variant);',
            'const V = {PLO: \'plo\', CHICKEN: \'chicken\'} as const; const pot = variant === V.PLO;',
            'const MOST = {plo: 3, chicken: 3} as Record<string, number>; const boards = MOST[variant] ?? 1;',
            'const LIMITS: {[K in Variant]?: string} = {plo: \'pot-limit\'}; const limit = LIMITS[variant] ?? \'no-limit\';',
            'const here = GUIDE_GAMES.find((game) => game.id === variant);',
            // Handed on as data: a table to a helper, an id to a component as an attribute.
            'const boards = pick(variant, {plo: 3, chicken: 3}) ?? 1;',
            'const cap = <Only game="plo" now={variant}><PotCap/></Only>;',
            // Read back off the object it is written in.
            'const pot = [{id: \'plo\'}, {id: \'chicken\'}].some((game) => game.id === variant);',
            'const pot = Object.values({PLO: \'plo\', CHICKEN: \'chicken\'}).includes(variant);',
            // By its place in a list.
            'const pot = variant === VARIANTS[1];',
            'const pot = [VARIANTS[1], VARIANTS[3]].includes(variant);',
            // One game's row or number by a dotted name, or under a name of its own, outside a
            // comparison or a case.
            'const FOUR = HOLE_CARDS.plo; const four = hole.length === FOUR;',
            'const {plo} = GAMES; const four = rules === plo;',
            'const pot = Object.is(rules, GAMES.plo);',
            // A count standing in for a game.
            'const tripleT = hole.length === 3;',
            'const omaha = hole.length === 4;',
            'const size = boards > 1 ? 4 : 2;',
            'const throwAway = GAMES[variant].dealt === 3;',
            'const chicken = GAMES[variant].parts[0] === \'any-board\' && GAMES[variant].boards.max === 3;',
            // A part of an id, or its spelling.
            'const tripleT = variant.startsWith(\'triple\') ? 3 : 2;',
            'if (variant.startsWith(\'hold\')) deal(2);',
            'const pot = variant[0] === \'p\';',
            'const pot = variant.length === 3;',
            'const pot = variant > \'p\' && variant < \'q\';',
            'const pot = \'plo chicken\'.split(\' \').includes(variant);',
            'const pot = \'plo|chicken\'.includes(variant);',
            'const pot = variant === \'pl\' + \'o\';',
            'const pot = /^pl.$/.test(variant);',
        ];
        for (const line of past) expect(idTests(line), line).toEqual([]);
        // And everything outside the two folders, which the guard does not read at all: the
        // feature's words, its server action, its routes and its pages.
        for (const outside of ['lib/learn/copy/poker-night.ts', 'lib/actions/poker-night.actions.ts', 'app/api/poker-night', 'app/(play)/play', 'app/(root)/poker-night']) {
            expect(existsSync(join(root, outside)), outside).toBe(true);
            expect(GUARDED.some((dir) => outside === dir || outside.startsWith(`${dir}/`)), outside).toBe(false);
        }
    });

    it('says where: the line, what is done there and the code, each id once', () => {
        const sample = [
            'export const limitOf = (v: Variant) =>',
            '    (v === \'plo\' ? \'pot-limit\' : \'no-limit\');',
            '',
            'const game = {variant: \'chicken\'};',
            'if (game.variant !== \'holdem\' && [\'plo\'].includes(game.variant)) deal();',
            'const fallen = stored ?? \'holdem\';',
        ].join('\n');
        expect(idTests(sample, 'sample.ts')).toEqual([
            {line: 2, what: 'an id compared', code: '(v === \'plo\' ? \'pot-limit\' : \'no-limit\');'},
            {line: 5, what: 'an id compared', code: 'if (game.variant !== \'holdem\' && [\'plo\'].includes(game.variant)) deal();'},
            {line: 5, what: 'a list of ids before includes', code: 'if (game.variant !== \'holdem\' && [\'plo\'].includes(game.variant)) deal();'},
            {line: 6, what: OUTSIDE, code: 'const fallen = stored ?? \'holdem\';'},
        ]);
        expect(idPlaces(sample, 'sample.ts')).toEqual(['outside', 'property', 'outside', 'outside', 'outside']);
    });
});

describe('poker night\'s source', () => {
    const files = GUARDED.flatMap(sourcesUnder).filter((file) => file !== TABLE);

    // A file's lists of ids as they are written: each one's name and its elements.
    const listsIn = (file: string): {name: string; ids: string[]}[] => {
        const source = parse(read(file), file);
        return idListsOf(source, file).map(({name, list}) => ({
            name,
            ids: list.elements.map((element) => {
                const inner = bare(element);
                return isText(inner) ? inner.text : `no string: ${element.getText(source)}`;
            }),
        }));
    };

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

    it('declares each list of ids where the guard looks for it, and each holds ids alone', () => {
        // Found by file and name: a list renamed or moved fails here by name, where the ids it
        // holds would otherwise only read as so many ids outside data.
        expect(listsIn(CONFIG)).toEqual([{name: 'VARIANTS', ids: [...VARIANTS]}, {name: 'ENABLED', ids: [...ENABLED.variants]}]);
        const frozen = listsIn(MIGRATE);
        // Version 2's games, frozen: the three it had.
        expect(frozen.find(({name}) => name === 'GAMES_V2')).toEqual({name: 'GAMES_V2', ids: ['holdem', 'plo', 'triple-t']});
        for (const known of ID_LISTS) {
            expect(files, known.file).toContain(known.file);
            expect(listsIn(known.file).some(({name}) => known.name.test(name)), `${known.file} ${known.name}`).toBe(true);
        }
        for (const {name, ids} of [...listsIn(CONFIG), ...frozen]) {
            expect(ids.length, name).toBeGreaterThan(0);
            for (const id of ids) expect(IDS.has(id), `${name}: ${id}`).toBe(true);
        }
        // No other file has one, whatever it names its lists.
        for (const file of files) if (file !== CONFIG && file !== MIGRATE) expect(listsIn(file), file).toEqual([]);
    });

    it('sees the ids there are, by where each stands: a walk that found none could not pass', () => {
        const places = files.flatMap((file) => idPlaces(read(file), file));
        const count = (place: Place | 'outside'): number => places.filter((found) => found === place).length;
        // Today: ten in the lists (VARIANTS' four, ENABLED's three, version 2's three), thirteen a
        // property's value or key (the default config, the guide's rows, the frozen tables and
        // steps, the one-tap labels) and two in types (the one-tap labels' own).
        expect(count('list')).toBeGreaterThanOrEqual(10);
        expect(count('property')).toBeGreaterThanOrEqual(13);
        expect(count('type')).toBeGreaterThanOrEqual(2);
        expect(places.length).toBe(count('list') + count('property') + count('type') + count('attribute') + count('outside'));
    });

    it('writes a game\'s id only as data: every test of one reads the rules table', () => {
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
