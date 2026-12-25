// The stored shapes, pinned whole.
//
// lib/poker-night/migrate reads back what a room keeps — a table's state under its version, a
// PokerHand row's summary — by shapes written as zod schemas, and one token moved in one of them (a
// board of six cards, a pid of no characters, a fifth status) changes what a stored table may hold.
// The bends in migrate.test.ts and the baselines beside this file catch such a move only where one
// of them happens to stand at that edge. Here each shape is printed whole instead — as JSON Schema
// (z.toJSONSchema: every key, type, bound, list and tuple, and whether a key nobody knows is taken),
// its keys and each `required` list sorted, so that the order a shape is written in is no part of it
// — and held to a file in fixtures/, written once:
//
//   shape-state-v1.json, shape-state-v2.json   the frozen versions' states
//   shape-state-v3.json                        the live version's
//   shape-summary-v1.json                      a PokerHand row written before version 2
//   shape-summary.json, shape-entry.json       a row as written today, and a line of its log
//
// A pin that fails says a stored shape changed: a state some table holds today may now be refused,
// which closes that table for good, or one no deploy ever wrote may now be dealt on.
//
// - A frozen version's (the states of versions 1 and 2, the row before version 2) is never meant:
//   what was stored under it is stored. Undo the change; its file is never written again.
// - The live state's: if the change is meant, it needs a new state version and a step in
//   lib/poker-night/migrate, and the old version keeps its file. Frozen then under lists of its own,
//   it must still print as that file says, which is what holds the frozen copy to the shape live
//   tables were written under; the new version's file is written beside it.
// - A PokerHand row's and its log line's: a row carries no version, so its shape moves in place,
//   and the change must still read every row already stored (summary-v1.json and summary-v2.json
//   keep some: a shape grown wider reads them, one grown narrower may not).
//
// When the live shape moves on purpose, whoever moves it deletes that one file and writes it afresh,
// in the commit that moves it, so the file's diff says what a stored table may now hold:
//
//   PN_WRITE_SHAPES=1 npx vitest run lib/poker-night/__tests__/stored-shapes.test.ts
//
// writes each pin that is missing and never one that is there.
//
// One cause is innocent: a zod upgrade that prints a schema differently (a keyword renamed, a bound
// spelled another way) fails every pin at once with no shape moved. Then all six are written again
// — deleted, and the line above run — in the commit that upgrades zod and in no other, after
// checking that no verdict moved: with the pins set aside every test still passes under the new
// zod, the bends below and migrate.test.ts's among them, and the print still tells apart every
// pair the test of the print below lists ("print what a pin is for").
//
// Two things no print shows, and bends hold them instead, at the foot of this file. Each is made of
// a stored state from the baselines, or a stored row: read first as it is, then with one thing
// changed — the change held to the one place it names — and asked both ways, of the version's own
// shape (fitsVersion) and of the reader (migrateState; migrateSummary for a row), under every label
// that has the rule.
//
// - A rule between fields, which is a function: a table's seats as many as its config says, a
//   hand's boards beside its runs, a pot's parts, and a config's own rules. A rule stood at from
//   one side only still lets the other side grow, so each is bent from both: a seat more than the
//   config says and a seat fewer; a board more than the runs, a run more than the boards, and one
//   fewer of either; a later board a card longer than the first and a card shorter; boards of one
//   card each; a list of winners or of shares more, and one fewer; a share more than a part has
//   winners and a share fewer, at each part of every pot. (A config's rules — its chips, the
//   boards its game runs — are held in migrate.test.ts, at each edge and a step past it. One of
//   them cannot be bent at all: no config the others allow takes more cards than a deck holds.)
// - A value of another type. A field that converts what it is handed prints exactly as the plain
//   one — z.coerce wherever it stands, z.preprocess in a tuple's place or a list, where a state
//   keeps most of its numbers — so no pin tells a number from a number written as text, and a
//   reader that took one would hand the engine the text (it hands back what was stored, never
//   what a shape made of it). Every place a shape takes a value at is read from its pin — so a
//   field a shape gains must be stood at too, and a place that takes things of two shapes (a
//   choice set ahead of a turn) is stood at in each — and bent once, in the first baseline that
//   holds a value there, to another type: a number or a flag to its text, a text to a number.
//   The state or the row is refused. One shape has no baseline to stand on, a call set ahead of
//   a turn in a version 1 state (those files keep 'call-any' alone): the flop state is read once
//   more with that choice made a call, and bent there.

import {existsSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {z} from 'zod';
import {STATE_VERSION} from '@/lib/poker-night/config';
import {fitsVersion, migrateState, migrateSummary, storedShapes} from '@/lib/poker-night/migrate';

const WRITE = process.env.PN_WRITE_SHAPES === '1';
const file = (name: string): string => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const read = <T>(name: string): T => JSON.parse(readFileSync(file(name), 'utf8')) as T;

type ShapeName = keyof ReturnType<typeof storedShapes>;

// Each pin and the shape it holds.
const PINS: Record<string, ShapeName> = {
    'shape-state-v1.json': 'TableStateV1',
    'shape-state-v2.json': 'TableStateV2',
    'shape-state-v3.json': 'TableStateV3',
    'shape-summary-v1.json': 'SummaryV1',
    'shape-summary.json': 'Summary',
    'shape-entry.json': 'entry',
};

// ── the print ──

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

// A schema with the order it was written in taken out: every object's keys sorted, and each list of
// the keys an object must have. Every other list keeps its order — a tuple's places, and a list of
// names: a hand's log stores a line's kind and its street as their places in ENTRY_KINDS and
// STREETS, and a row's pin prints both lists by name. (An ask's answer is pinned as a number up to
// the last one, so the order of ASK_ANSWERS is no pin's to hold: fixtures-v2.test.ts reads each
// stored answer by its name.)
const ordered = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(ordered);
    if (!isRecord(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map((key) => {
        const inner = value[key];
        return [key, key === 'required' && Array.isArray(inner) ? [...inner].sort() : ordered(inner)];
    }));
};

// A shape as what it takes in (io 'input': a strict object says it takes no other key, a plain one
// says nothing), with nothing shared by reference, as plain JSON.
const schemaOf = (shape: z.ZodType): unknown =>
    JSON.parse(JSON.stringify(ordered(z.toJSONSchema(shape, {io: 'input', reused: 'inline', unrepresentable: 'any'}))));

// A pin's bytes: two spaces a level, a newline at the end.
const printed = (shape: z.ZodType): string => `${JSON.stringify(schemaOf(shape), null, 2)}\n`;

// Where two JSON values differ, each place by its path with what the first holds there and what
// the second does. Two lists of different lengths are one place.
type Moved = {at: string; was: unknown; now: unknown};
const movedBetween = (was: unknown, now: unknown, at = ''): Moved[] => {
    if (Array.isArray(was) && Array.isArray(now) && was.length === now.length) return was.flatMap((item, k) => movedBetween(item, now[k], `${at}[${k}]`));
    if (isRecord(was) && isRecord(now)) {
        return [...new Set([...Object.keys(was), ...Object.keys(now)])].sort().flatMap((key) => {
            const inner = at === '' ? key : `${at}.${key}`;
            return key in was && key in now ? movedBetween(was[key], now[key], inner) : [{at: inner, was: was[key], now: now[key]}];
        });
    }
    return Object.is(was, now) ? [] : [{at, was, now}];
};
const say = ({at, was, now}: Moved): string => `${at}: ${JSON.stringify(was) ?? 'nothing'} -> ${JSON.stringify(now) ?? 'nothing'}`;

describe('the stored shapes', () => {
    it.runIf(WRITE)('are written once: a pin that is missing, never one that is there (PN_WRITE_SHAPES=1)', () => {
        const shapes = storedShapes();
        for (const [name, shape] of Object.entries(PINS)) {
            // 'wx' fails on a file that is there, should one appear between the look and the write.
            if (!existsSync(file(name))) writeFileSync(file(name), printed(shapes[shape]), {flag: 'wx'});
        }
    });

    it('are every shape the reader hands out, a file each, the live state\'s among them and no file left over', () => {
        expect(Object.values(PINS).sort()).toEqual(Object.keys(storedShapes()).sort());
        // The commit that moves the version writes the new one's file, and keeps the old one's.
        expect(PINS[`shape-state-v${STATE_VERSION}.json`]).toBe(`TableStateV${STATE_VERSION}`);
        const kept = readdirSync(fileURLToPath(new URL('./fixtures', import.meta.url))).filter((name) => name.startsWith('shape-'));
        expect(kept.sort()).toEqual(Object.keys(PINS).sort());
    });

    it('print what a pin is for — a bound, a list, a key that may be missing, a key nobody knows — and nothing of the order a shape is written in', () => {
        const int = z.number().int();
        const apart: [string, z.ZodType, z.ZodType][] = [
            ['a number\'s top', int.min(0).max(51), int.min(0).max(52)],
            ['a number\'s bottom', int.min(0), int],
            ['a whole number', int, z.number()],
            ['a list\'s most', z.array(int).max(5), z.array(int).max(6)],
            ['a list\'s least', z.array(int).min(1).max(3), z.array(int).max(3)],
            ['a list of exactly so many', z.array(int).length(5), z.array(int).min(5)],
            ['a text\'s least', z.string().min(1), z.string()],
            ['a text\'s most', z.string().max(40), z.string().max(41)],
            ['a name in a list', z.enum(['open', 'closed']), z.enum(['open', 'closed', 'closing'])],
            ['a number in a list', z.union([z.literal(1), z.literal(2)]), z.union([z.literal(1), z.literal(2), z.literal(3)])],
            ['the number a state is labelled', z.literal(2), z.literal(3)],
            ['a value that may be null', int.nullable(), int],
            ['a key that may be missing', z.object({best: int}), z.object({best: int.optional()})],
            ['a key more', z.object({pid: z.string()}), z.object({pid: z.string(), leaveAfter: z.boolean()})],
            ['a key nobody knows', z.strictObject({pid: z.string()}), z.object({pid: z.string()})],
            ['a place in a tuple', z.tuple([int, int.min(0)]), z.tuple([int, int])],
            ['a tuple\'s length', z.tuple([int, int]), z.tuple([int, int, int])],
            ['a choice between two shapes', z.union([z.object({kind: z.literal('call'), amount: int}), z.object({kind: z.literal('check')})]), z.object({kind: z.literal('check')})],
        ];
        for (const [what, one, other] of apart) expect(printed(one), what).not.toBe(printed(other));
        // The same keys in another order are the same shape.
        expect(printed(z.object({seat: int, pid: z.string(), away: z.boolean()}))).toBe(printed(z.object({away: z.boolean(), pid: z.string(), seat: int})));
    });

    it('do not print a rule between fields, or a field that takes another type and converts it: those are the bends\' to hold', () => {
        // Each pair prints alike, and reads differently: the first of the pair refuses, or takes,
        // what the second does not. The bends at the foot of this file stand where a pin cannot.
        const int = z.number().int();
        const seats = z.object({seats: int, taken: int});
        const made = z.preprocess((value) => Number(value), int);
        const alike: [string, z.ZodType, z.ZodType, unknown][] = [
            ['a rule between two fields', seats.refine((table) => table.taken <= table.seats), seats, {seats: 2, taken: 3}],
            ['a number that may be written as text', z.coerce.number().int(), int, '12'],
            ['such a number at a key', z.object({at: z.coerce.number().int()}), z.object({at: int}), {at: '12'}],
            ['such a number in a tuple', z.tuple([z.coerce.number().int(), int]), z.tuple([int, int]), ['12', 3]],
            ['a number made of whatever it is handed', made, int, '12'],
            ['such a number in a tuple', z.tuple([made, int]), z.tuple([int, int]), ['12', 3]],
            ['such a number in a list', z.array(made), z.array(int), ['12']],
            ['a flag that may be any value', z.coerce.boolean(), z.boolean(), 'no'],
            ['such a flag at a key', z.object({away: z.coerce.boolean()}), z.object({away: z.boolean()}), {away: 'no'}],
            ['a text that may be a number', z.coerce.string().min(1), z.string().min(1), 5],
            ['such a text in a list', z.array(z.coerce.string().min(1)), z.array(z.string().min(1)), [5]],
        ];
        for (const [what, one, other, value] of alike) {
            expect(printed(one), what).toBe(printed(other));
            expect(one.safeParse(value).success, what).not.toBe(other.safeParse(value).success);
        }
    });

    it.each(Object.entries(PINS))('%s is %s, whole', (name, shape) => {
        expect(existsSync(file(name)), `${name} is missing: the top of this file says when a pin is written`).toBe(true);
        const pinned = read<unknown>(name);
        const live = schemaOf(storedShapes()[shape]);
        expect(movedBetween(pinned, live).map(say), `${shape} no longer prints as ${name}: a stored shape changed (the top of this file says what that asks for)`).toEqual([]);
        expect(live).toStrictEqual(pinned);
    });
});

// ── the rules a print cannot show ──

type Pot = {amount: number; eligible: number[]; winners: number[][]; shares: number[][]};
type Paid = {pots: Pot[]};
type Dealt = {deck: number[][]; boards: number[][]; result: Paid | null};
type Stored = {v: number; config: {seats: number}; seats: unknown[]; hand: Dealt | null};
type FlatPot = {amount: number; eligible: number[]; winners: number[]; shares: number[]};
type Ahead = {kind: string; amount?: number; atBet: number};
type StoredV1 = {
    v: number; config: {seats: number}; seats: unknown[];
    hand: {deck: number[]; board: number[]; currentBet: number; seats: {streetBet: number; pre: Ahead | null}[]; result: {pots: FlatPot[]} | null} | null;
};
type Named<S> = {kind: string; state: S};

const corpusOf = <S>(name: string): Named<S>[] => read<{states: Named<S>[]}>(name).states.map(({kind, state}, k) => ({kind: `${name} ${k} (${kind})`, state}));

// Every version 2 state the baselines keep, and every version 1 one.
const V2: Named<Stored>[] = [{kind: 'state-v2-showdown.json', state: read<Stored>('state-v2-showdown.json')}, ...corpusOf<Stored>('state-v2-corpus.json')];
const V1: Named<StoredV1>[] = [
    {kind: 'state-v1.json', state: read<StoredV1>('state-v1.json')}, {kind: 'state-v1-showdown.json', state: read<StoredV1>('state-v1-showdown.json')},
    ...corpusOf<StoredV1>('state-v1-corpus.json'),
];

// A stored version 2 state under each label that has the rules: as stored, and as a version 3
// table holds it — the number moved and nothing else (migrate.v2ToV3). A version 1 state is read
// under its own label alone.
type Label = 1 | 2 | 3;
const LABELS = [2, 3] as const;
const under = <S extends {v: number}>(label: Label, state: S): S => (state.v === label ? state : {...state, v: label});

// Whether a state is read under its label, asked both ways: of that version's own shape, and of
// the reader.
const taken = (label: Label, state: unknown): [boolean, boolean] => [fitsVersion(label, state), migrateState(state) !== null];

// A copy with one thing changed, and the places where it then differs from what it was made of.
const bend = <S>(whole: S, change: (copy: S) => void): S => {
    const copy = structuredClone(whole);
    change(copy);
    return copy;
};
const placesOf = (whole: unknown, bent: unknown): string[] => movedBetween(whole, bent).map(({at}) => at);

// Every bend of every state of a list, under each label: the state is read as it is, the bend
// moves the places it names and no other, and what it makes is refused both ways — or, where the
// version's own shape never had the rule (`READ_LAST`), is taken by that shape and refused by the
// reader's check of what the steps made. Hands back how many bends it stood on.
type Bend<S> = {what: string; places: string[]; change: (copy: S) => void};
const REFUSED: [boolean, boolean] = [false, false];
const READ_LAST: [boolean, boolean] = [true, false];
const refusedAt = <S extends {v: number}>(labels: readonly Label[], list: Named<S>[], bendsOf: (state: S) => Bend<S>[], verdict = REFUSED): number => {
    let bends = 0;
    for (const {kind, state} of list) {
        for (const label of labels) {
            const whole = under(label, state);
            expect(taken(label, whole), `${kind} labelled ${label}, as stored`).toEqual([true, true]);
            for (const {what, places, change} of bendsOf(state)) {
                const bent = bend(whole, change);
                expect(placesOf(whole, bent), `${kind}: ${what}`).toEqual(places);
                expect(taken(label, bent), `${kind} labelled ${label}: ${what}`).toEqual(verdict);
                bends++;
            }
        }
    }
    return bends;
};

// A table's seats made one more than its config says (an empty seat at the end) or one fewer (the
// last seat gone). Every seat left has a seat's shape, so the count is alone in refusing the table.
const unevenSeats = <S extends {config: {seats: number}; seats: unknown[]}>(state: S): Bend<S>[] => [
    {what: `${state.config.seats + 1} seats where the config says ${state.config.seats}`, places: ['seats'], change: (s) => {
        s.seats.push(null);
    }},
    {what: `${state.config.seats - 1} seats where the config says ${state.config.seats}`, places: ['seats'], change: (s) => {
        s.seats.pop();
    }},
];

// A hand's boards and its runs made to differ in number, each way one of the two lists can be
// changed to do it: a board more or a run more (a hand on one board or two: a fourth of either is
// refused as a fourth, whatever stands beside it), a board fewer or a run fewer (a hand on two or
// three). A board added is the first board over again and a run added the first run, so the boards
// stay level and every run is five cards: the two counts are alone in refusing the hand.
type CountBend = {what: string; field: 'boards' | 'deck'; lists: number[][]};
const unevenBoards = (hand: Dealt): CountBend[] => [
    ...(hand.boards.length < 3 ? [
        {what: 'a board more than the runs', field: 'boards' as const, lists: [...hand.boards, hand.boards[0]]},
        {what: 'a run more than the boards', field: 'deck' as const, lists: [...hand.deck, hand.deck[0]]},
    ] : []),
    ...(hand.boards.length > 1 ? [
        {what: 'a board fewer than the runs', field: 'boards' as const, lists: hand.boards.slice(0, -1)},
        {what: 'a run fewer than the boards', field: 'deck' as const, lists: hand.deck.slice(0, -1)},
    ] : []),
];

// A board after the first made a card longer than it (the next card of its own run) or a card
// shorter. The first board is as stored — none out, the flop, the turn or the river — there are as
// many boards as runs still, and no board is longer than five cards, so the boards being level is
// alone in refusing the hand.
type LevelBend = {what: string; k: number; board: number[]};
const unlevel = (hand: Dealt): LevelBend[] => hand.boards.flatMap((board, k) => (k === 0 ? [] : [
    ...(board.length < 5 ? [{what: `board ${k + 1} a card longer than the first`, k, board: hand.deck[k].slice(0, board.length + 1)}] : []),
    ...(board.length > 0 ? [{what: `board ${k + 1} a card shorter than the first`, k, board: board.slice(0, -1)}] : []),
]));

// A paid pot's two lists made to differ in number, each way one field of the pot can be changed to
// do it: a list of shares dropped, or one of winners (a pot of two or three parts); a list of
// winners more, or one of shares (a pot of one part or two: a fourth list is refused as a fourth,
// whatever stands beside it). Nothing else about the pot is out of its shape — each list still has
// one to three lists in it, and each list of winners a winner — so the rule between the two lists
// is alone in refusing it.
type PotBend = {what: string; field: 'winners' | 'shares'; lists: number[][]};
const unevenParts = (pot: Pot): PotBend[] => [
    ...(pot.winners.length > 1 ? [
        {what: 'a list of shares dropped', field: 'shares' as const, lists: pot.shares.slice(0, -1)},
        {what: 'a list of winners dropped', field: 'winners' as const, lists: pot.winners.slice(0, -1)},
    ] : []),
    ...(pot.winners.length < 3 ? [
        {what: 'a list of winners more', field: 'winners' as const, lists: [...pot.winners, pot.winners[0]]},
        {what: 'a list of shares more', field: 'shares' as const, lists: [...pot.shares, pot.shares[0]]},
    ] : []),
];
const bentPot = (pot: Pot, {field, lists}: PotBend): Pot => ({...pot, [field]: lists});
// The case the review named: two lists of winners beside one of shares.
const twoBesideOne = (pot: Pot): boolean => pot.winners.length === 2 && pot.shares.length === 1;

// One part's shares made to differ in number from its winners — a share more (of no chips), or the
// last share gone — at each part of the pot in turn. The pot has as many lists of shares as of
// winners still, and a list of shares is any whole chips, none included, so a share for each
// winner of a part is alone in refusing the pot.
type ShareBend = {what: string; k: number; shares: number[]};
const unevenShares = (pot: {shares: number[][]}): ShareBend[] => pot.shares.flatMap((shares, k) => [
    {what: `part ${k + 1} with a share more than it has winners`, k, shares: [...shares, 0]},
    {what: `part ${k + 1} with a share fewer than it has winners`, k, shares: shares.slice(0, -1)},
]);

describe('the rules a print cannot show', () => {
    it('refuse a hand whose boards hold one card each, labelled 2 and labelled 3', () => {
        const dealt = V2.filter(({state}) => state.hand !== null);
        for (const {kind, state} of dealt) {
            expect(state.v, kind).toBe(2);
            for (const label of LABELS) {
                const whole = under(label, state);
                const bent = bend(whole, (s) => {
                    s.hand!.boards = s.hand!.deck.map((run) => run.slice(0, 1));
                });
                expect(taken(label, whole), `${kind} labelled ${label}, as stored`).toEqual([true, true]);
                // The boards are all that changed: as many as before, level, a card each.
                expect(placesOf(whole, bent), kind).toEqual(state.hand!.boards.map((_, k) => `hand.boards[${k}]`));
                expect(bent.hand!.boards.map((board) => board.length), kind).toEqual(state.hand!.boards.map(() => 1));
                expect(taken(label, bent), `${kind} labelled ${label}, one card a board`).toEqual([false, false]);
            }
        }
        // Every hand the baselines keep: on one board, two and three, with none out, the flop, the
        // turn and the river.
        expect(dealt).toHaveLength(93);
        expect([...new Set(dealt.map(({state}) => state.hand!.boards.length))].sort()).toEqual([1, 2, 3]);
        expect([...new Set(dealt.map(({state}) => state.hand!.boards[0].length))].sort()).toEqual([0, 3, 4, 5]);
    });

    it('refuse a version 1 hand whose board holds one card, though its own shape takes it: the rule is the live shape\'s, read last', () => {
        // Version 1's shape never had the rule (a board is five cards or fewer), and its step keeps
        // the board it is handed, as the one board of the hand: what refuses the state is the check
        // of what the steps made, by the same list of lengths the two shapes above read.
        const dealt = V1.filter(({state}) => state.hand !== null);
        for (const {kind, state} of dealt) {
            expect(state.v, kind).toBe(1);
            const bent = bend(state, (s) => {
                s.hand!.board = s.hand!.deck.slice(0, 1);
            });
            expect(taken(1, state), `${kind}, as stored`).toEqual([true, true]);
            expect(placesOf(state, bent), kind).toEqual(['hand.board']);
            expect(bent.hand!.board, kind).toHaveLength(1);
            expect(taken(1, bent), `${kind}, one card on the board`).toEqual([true, false]);
        }
        expect(dealt).toHaveLength(40);
        expect([...new Set(dealt.map(({state}) => state.hand!.board.length))].sort()).toEqual([0, 3, 4, 5]);
    });

    it('refuse a pot with two lists of winners beside one of shares, and every other way the two differ in number, labelled 2 and labelled 3', () => {
        const paid = V2.flatMap(({kind, state}) => (state.hand?.result?.pots ?? []).flatMap((pot, k) => unevenParts(pot).map((how) => ({kind, state, k, pot, how}))));
        for (const {kind, state, k, pot, how} of paid) {
            for (const label of LABELS) {
                const whole = under(label, state);
                const bent = bend(whole, (s) => {
                    s.hand!.result!.pots[k] = bentPot(pot, how);
                });
                expect(taken(label, whole), `${kind} labelled ${label}, as stored`).toEqual([true, true]);
                expect(placesOf(whole, bent), kind).toEqual([`hand.result.pots[${k}].${how.field}`]);
                expect(taken(label, bent), `${kind} labelled ${label}, pot ${k}: ${how.what}`).toEqual([false, false]);
            }
        }
        // Thirty-seven paid pots in thirty-three states: twenty-seven of one part (two bends each),
        // three of two (four) and seven of three (two). Two lists of winners beside one of shares
        // comes of each pot of one part, given a list of winners more, and of each pot of two, a
        // list of shares dropped.
        expect(new Set(paid.map(({kind}) => kind)).size).toBe(33);
        expect(paid).toHaveLength(27 * 2 + 3 * 4 + 7 * 2);
        expect(paid.filter(({pot, how}) => twoBesideOne(bentPot(pot, how)))).toHaveLength(27 + 3);
    });

    it('refuse a PokerHand row with such a pot: history reads a pot by the same rule', () => {
        // A row written before version 2 keeps flat pots, one list of winners and one of shares,
        // and cannot say it.
        const rows = read<Paid[]>('summary-v2.json');
        const paid = rows.flatMap((row, r) => row.pots.flatMap((pot, k) => unevenParts(pot).map((how) => ({row, r, k, pot, how}))));
        for (const {row, r, k, pot, how} of paid) {
            const bent = bend(row, (s) => {
                s.pots[k] = bentPot(pot, how);
            });
            expect(migrateSummary(row), `row ${r}, as stored`).toBe(row);
            expect(placesOf(row, bent), `row ${r}`).toEqual([`pots[${k}].${how.field}`]);
            expect(migrateSummary(bent), `row ${r}, pot ${k}: ${how.what}`).toBeNull();
        }
        // Six rows: five pots of one part and three of three.
        expect(rows).toHaveLength(6);
        expect(paid).toHaveLength(5 * 2 + 3 * 2);
        expect(paid.filter(({pot, how}) => twoBesideOne(bentPot(pot, how)))).toHaveLength(5);
    });

    it('refuse a table with a seat more than its config says, and one with a seat fewer, labelled 1, 2 and 3', () => {
        for (const {kind, state} of [...V1, ...V2]) expect(state.seats, kind).toHaveLength(state.config.seats);
        // Forty-one version 1 tables under their own label, ninety-seven version 2 ones under two.
        expect(refusedAt([1], V1, unevenSeats)).toBe(41 * 2);
        expect(refusedAt(LABELS, V2, unevenSeats)).toBe(97 * 2 * 2);
        // From two seats, where a seat fewer leaves one, to nine, where a seat more makes ten.
        expect([...new Set(V2.map(({state}) => state.config.seats))].sort()).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    });

    it('refuse a hand with a board more than its runs or a run more than its boards, and with one fewer of either, labelled 2 and labelled 3', () => {
        const dealt = V2.filter(({state}) => state.hand !== null);
        const bends = refusedAt(LABELS, dealt, ({hand}) => unevenBoards(hand!).map(({what, field, lists}) => ({
            what, places: [`hand.${field}`], change: (s) => {
                s.hand![field] = lists;
            },
        })));
        // Ninety-three hands: eighty-two on one board or two take one more of either list, and
        // sixteen on two or three one fewer (the five on two boards take both).
        const boards = dealt.map(({state}) => state.hand!.boards.length);
        expect([boards.filter((n) => n < 3).length, boards.filter((n) => n > 1).length, boards.filter((n) => n === 2).length]).toEqual([82, 16, 5]);
        expect(bends).toBe((82 * 2 + 16 * 2) * 2);
    });

    it('refuse a hand whose boards are not level — a later board a card longer than the first, or a card shorter — labelled 2 and labelled 3', () => {
        const several = V2.filter(({state}) => (state.hand?.boards.length ?? 0) > 1);
        const bends = refusedAt(LABELS, several, ({hand}) => unlevel(hand!).map(({what, k, board}) => ({
            what, places: [`hand.boards[${k}]`], change: (s) => {
                s.hand!.boards[k] = board;
            },
        })));
        // Sixteen hands on two boards or three, twenty-seven boards after a first between them:
        // four with none out (a card longer), ten on the flop or the turn (either) and thirteen on
        // the river (a card shorter).
        const later = several.flatMap(({state}) => state.hand!.boards.slice(1).map((board) => board.length));
        expect(several).toHaveLength(16);
        expect([later.filter((n) => n === 0).length, later.filter((n) => n === 3 || n === 4).length, later.filter((n) => n === 5).length]).toEqual([4, 10, 13]);
        expect(bends).toBe((4 + 10 * 2 + 13) * 2);
    });

    it('refuse a pot with a share more than a part has winners, or a share fewer, at each part of every paid pot, labelled 2 and labelled 3', () => {
        const paid = V2.filter(({state}) => (state.hand?.result?.pots.length ?? 0) > 0);
        const bends = refusedAt(LABELS, paid, ({hand}) => hand!.result!.pots.flatMap((pot, i) => unevenShares(pot).map(({what, k, shares}) => ({
            what: `pot ${i}, ${what}`, places: [`hand.result.pots[${i}].shares[${k}]`], change: (s) => {
                s.hand!.result!.pots[i].shares[k] = shares;
            },
        }))));
        // Thirty-seven paid pots in thirty-three states, fifty-four parts between them, seventeen
        // of those a part after the pot's first; two parts are split between two winners.
        const parts = paid.flatMap(({state}) => state.hand!.result!.pots.flatMap((pot) => pot.winners.map((winners, k) => ({k, winners: winners.length}))));
        expect(paid).toHaveLength(33);
        expect([parts.length, parts.filter(({k}) => k > 0).length, parts.filter(({winners}) => winners > 1).length]).toEqual([54, 17, 2]);
        expect(bends).toBe(54 * 2 * 2);
    });

    it('refuse a version 1 pot with a share more than it has winners, or a share fewer, though its own shape takes it: the rule is the live shape\'s, read last', () => {
        // Version 1 kept a pot's winners and its shares as two flat lists and never held one to the
        // other. Its step makes them the pot's one part, and the check of what the steps made
        // refuses a part whose shares are not one a winner.
        const paid = V1.filter(({state}) => (state.hand?.result?.pots.length ?? 0) > 0);
        const bends = refusedAt([1], paid, ({hand}) => hand!.result!.pots.flatMap((pot, i) => [
            {what: `pot ${i} with a share more than it has winners`, shares: [...pot.shares, 0]},
            {what: `pot ${i} with a share fewer than it has winners`, shares: pot.shares.slice(0, -1)},
        ].map(({what, shares}) => ({
            what, places: [`hand.result.pots[${i}].shares`], change: (s) => {
                s.hand!.result!.pots[i].shares = shares;
            },
        }))), READ_LAST);
        // Twenty-two paid pots in fifteen states.
        expect(paid).toHaveLength(15);
        expect(bends).toBe(22 * 2);
    });

    it('refuse a PokerHand row with a share more than a part has winners, or a share fewer', () => {
        const rows = read<Paid[]>('summary-v2.json');
        let bends = 0;
        rows.forEach((row, r) => {
            expect(migrateSummary(row), `row ${r}, as stored`).toBe(row);
            row.pots.forEach((pot, i) => {
                for (const {what, k, shares} of unevenShares(pot)) {
                    const bent = bend(row, (s) => {
                        s.pots[i].shares[k] = shares;
                    });
                    expect(placesOf(row, bent), `row ${r}`).toEqual([`pots[${i}].shares[${k}]`]);
                    expect(migrateSummary(bent), `row ${r}, pot ${i}, ${what}`).toBeNull();
                    bends++;
                }
            });
        });
        // Five pots of one part and three of three: fourteen parts.
        expect(bends).toBe((5 + 3 * 3) * 2);
    });
});

// ── a value of another type ──

// The way to a value inside a stored thing — a key or an index a step — and every value it holds
// that is no list and no object: a number, a flag, a text, with the keys it stands among where an
// object holds it. A null says nothing of the type its place takes, and is passed over.
type Way = (string | number)[];
type Leaf = {way: Way; among: string; value: number | boolean | string};
const keysOf = (thing: Record<string, unknown>): string => Object.keys(thing).sort().join(', ');
const leavesOf = (value: unknown, way: Way = [], among = ''): Leaf[] => {
    if (Array.isArray(value)) return value.flatMap((item, k) => leavesOf(item, [...way, k]));
    if (isRecord(value)) return Object.keys(value).flatMap((key) => leavesOf(value[key], [...way, key], keysOf(value)));
    return value === null ? [] : [{way, among, value: value as Leaf['value']}];
};

// The way as movedBetween writes it, and the place it leads to in the shape: the same with every
// index taken out but a last one. A list of things is one place however many it holds (every
// seat's stack), while the index a value itself stands at is kept: a tuple's places are shapes of
// their own (a ledger event's time, its kind, its amount).
const wayText = (way: Way): string => way.map((step, k) => (typeof step === 'number' ? `[${step}]` : `${k === 0 ? '' : '.'}${step}`)).join('');
const placeOf = (way: Way): string => way.map((step, k) => (typeof step !== 'number' ? `${k === 0 ? '' : '.'}${step}` : k === way.length - 1 ? `[${step}]` : '[]')).join('');

// Every place a pinned shape takes a value at, read from its pin: a key a step, the things of a
// list one place, each place of a tuple its own, a place that may be null the place of its value.
// One place may take things of more than one shape — a choice set ahead of a turn is one of two,
// and a call keeps its amount — and a field of the one is not the other's, though both are named
// alike: there a value's place is told by the keys it stands among as well, so that each shape is
// stood at by itself.
type Pinned = {place: string; among: string};
const pinnedIn = (schema: unknown, at = '', among = ''): Pinned[] => {
    if (!isRecord(schema) || schema.type === 'null') return [];
    if (Array.isArray(schema.anyOf)) return schema.anyOf.flatMap((one) => pinnedIn(one, at, among));
    if (schema.type === 'object') {
        const properties = isRecord(schema.properties) ? schema.properties : {};
        return Object.entries(properties).flatMap(([key, inner]) => pinnedIn(inner, at === '' ? key : `${at}.${key}`, keysOf(properties)));
    }
    if (schema.type === 'array') return Array.isArray(schema.prefixItems) ? schema.prefixItems.flatMap((one, k) => pinnedIn(one, `${at}[${k}]`)) : pinnedIn(schema.items, `${at}[]`);
    return [{place: at, among}];
};
type Pin = {places: string[]; nameOf: (place: string, among: string) => string};
const pinOf = (name: string): Pin => {
    const pinned = pinnedIn(read<unknown>(name));
    const shapes = new Map<string, Set<string>>();
    for (const {place, among} of pinned) shapes.set(place, (shapes.get(place) ?? new Set<string>()).add(among));
    const nameOf = (place: string, among: string): string => ((shapes.get(place)?.size ?? 1) > 1 ? `${place} (among ${among})` : place);
    return {places: [...new Set(pinned.map(({place, among}) => nameOf(place, among)))], nameOf};
};

// A value as another type: a number or a flag as its text, a text as a number.
const asAnotherType = (value: Leaf['value']): string | number => (typeof value === 'string' ? value.length : String(value));

// One bend a place of a pin: the first of a list of stored things to hold a value there.
type Found = Leaf & {place: string; kind: string; whole: unknown};
const firstAt = (pin: Pin, list: Named<unknown>[]): Found[] => {
    const found = new Map<string, Found>();
    for (const {kind, state} of list) {
        for (const leaf of leavesOf(state)) {
            const place = pin.nameOf(placeOf(leaf.way), leaf.among);
            if (!found.has(place)) found.set(place, {...leaf, place, kind, whole: state});
        }
    }
    return [...found.values()];
};

// The stored thing with the value at the end of a way as another type, and no other place changed.
const mistyped = ({whole, way, value}: Found): unknown => {
    const bent = bend(whole, (copy) => {
        let at = copy as Record<string | number, unknown>;
        for (const step of way.slice(0, -1)) at = at[step] as Record<string | number, unknown>;
        at[way[way.length - 1]] = asAnotherType(value);
    });
    expect(placesOf(whole, bent)).toEqual([wayText(way)]);
    return bent;
};
const said = ({kind, way, value}: Found): string => `${kind}: ${wayText(way)} ${JSON.stringify(value)} as ${JSON.stringify(asAnotherType(value))}`;
const typesOf = (found: Found[]): Record<string, number> => Object.fromEntries(['number', 'boolean', 'string'].map((type) => [type, found.filter(({value}) => typeof value === type).length]));

// The places of a pin no bend stood at. (A bend stands at the index a value is found at; in a pin a
// plain list's values are one place.)
const unstood = (pin: Pin, found: Found[]): string[] => {
    const stood = new Set(found.flatMap(({place}) => [place, place.replace(/\[\d+\]$/, '[]')]));
    return pin.places.filter((place) => !stood.has(place));
};

describe('a value of another type', () => {
    // No version 1 file keeps a call set ahead of a turn — the three choices they hold are each
    // 'call-any' — so no baseline holds a value at any place of that shape. The flop state's first
    // seat faces a bet of 100 with 'call-any' chosen; here it is read once more having chosen to
    // call the 100 instead, which the engine keeps as the amount beside the bet it was chosen at.
    const CALL_AHEAD: Named<StoredV1> = {
        kind: 'state-v1.json, with a call of 100 chosen ahead of the turn',
        state: bend(V1[0].state, (s) => {
            s.hand!.seats[0].pre = {kind: 'call', amount: 100, atBet: 100};
        }),
    };
    const CALL = 'amount, atBet, kind';
    const CALL_PLACES = [`hand.seats[].pre.kind (among ${CALL})`, 'hand.seats[].pre.amount', `hand.seats[].pre.atBet (among ${CALL})`];

    // The states read under each label, and the pin of the shape that reads them.
    const STATES: [Label, string, Named<{v: number}>[]][] = [[1, 'shape-state-v1.json', [...V1, CALL_AHEAD]], [2, 'shape-state-v2.json', V2], [3, 'shape-state-v3.json', V2]];
    const ROW_PINS = ['shape-summary-v1.json', 'shape-summary.json'];

    it('is looked for in every shape that is pinned: each version\'s state, a row of either age, and a line of its log inside the row', () => {
        expect([...STATES.map(([, pin]) => pin), ...ROW_PINS, 'shape-entry.json'].sort()).toEqual(Object.keys(PINS).sort());
        expect(STATES.map(([, pin]) => [pin, PINS[pin]])).toEqual(STATES.map(([label]) => [`shape-state-v${label}.json`, `TableStateV${label}`]));
        // A line of the log is pinned by itself and again inside each row, where the rows are bent.
        const line = pinOf('shape-entry.json').places;
        for (const pin of ROW_PINS) expect(pinOf(pin).places, pin).toEqual(expect.arrayContaining(line.map((place) => `log[].${place}`)));
        expect(line).toHaveLength(9);
        // The one place of the pins that takes two shapes: a choice set ahead of a turn, whose
        // kind and whose bet are named in both.
        const twoShaped = (pin: string): string[] => pinOf(pin).places.filter((place) => place.includes(' (among ')).sort();
        for (const [, pin] of STATES) {
            expect(twoShaped(pin), pin).toEqual([
                `hand.seats[].pre.atBet (among ${CALL})`, 'hand.seats[].pre.atBet (among atBet, kind)', `hand.seats[].pre.kind (among ${CALL})`, 'hand.seats[].pre.kind (among atBet, kind)',
            ]);
        }
        for (const pin of [...ROW_PINS, 'shape-entry.json']) expect(twoShaped(pin), pin).toEqual([]);
    });

    it('is refused at every place a stored state takes a value, labelled 1, 2 and 3: a number or a flag written as text, a text given as a number', () => {
        const places: Record<number, string[]> = {};
        const types: Record<number, Record<string, number>> = {};
        const left: Record<number, string[]> = {};
        for (const [label, name, list] of STATES) {
            const pin = pinOf(name);
            const found = firstAt(pin, list.map(({kind, state}) => ({kind: `${kind} labelled ${label}`, state: under(label, state)})));
            for (const at of found) {
                expect(taken(label, at.whole), `${at.kind}, as stored`).toEqual([true, true]);
                expect(taken(label, mistyped(at)), said(at)).toEqual([false, false]);
            }
            places[label] = found.map(({place}) => place);
            types[label] = typesOf(found);
            left[label] = unstood(pin, found);
        }
        // Every place each shape takes a value at, by its pin.
        expect(left).toEqual({1: [], 2: [], 3: []});
        expect(STATES.map(([, pin]) => pinOf(pin).places.length)).toEqual([112, 122, 122]);
        // The places the version 1 files leave to the copy: the three choices they keep ahead of a
        // turn, the flop state's first seat's among them, and the call it is given, read as it is.
        const ahead = V1.flatMap(({state}) => (state.hand?.seats ?? []).flatMap(({pre}) => (pre === null ? [] : [pre.kind])));
        expect(ahead).toEqual(['call-any', 'call-any', 'call-any']);
        expect(V1[0].state.hand).toMatchObject({currentBet: 100, seats: [{streetBet: 0, pre: {kind: 'call-any', atBet: 100}}, {}, {}, {}]});
        expect(placesOf(V1[0].state, CALL_AHEAD.state)).toEqual(['hand.seats[0].pre.amount', 'hand.seats[0].pre.kind']);
        const inFiles = new Set(firstAt(pinOf('shape-state-v1.json'), V1).map(({place}) => place));
        expect(places[1].filter((place) => !inFiles.has(place))).toEqual(CALL_PLACES);
        // The bends: one for each index a value is found at, so more than the pins' places (a run's
        // five cards are five). What a version 2 state holds it holds under either label.
        expect(places[3]).toEqual(places[2]);
        expect([places[1].length, places[2].length]).toEqual([132, 145]);
        expect(types).toEqual({1: {number: 104, boolean: 14, string: 14}, 2: {number: 110, boolean: 15, string: 20}, 3: {number: 110, boolean: 15, string: 20}});
        // Among them the places a review stood at with a changed reader: the hand's number as text,
        // a pid as a number, a seat's flags as text.
        for (const [label] of STATES) expect(places[label], `labelled ${label}`).toEqual(expect.arrayContaining(['v', 'handNo', 'hostPid', 'seats[].pid', 'seats[].sittingOut', 'seats[].leaving', 'ledger[].events[][0]']));
    });

    it('is refused at every place a PokerHand row takes a value, a row written before version 2 and the rows written since', () => {
        const [pinBefore, pinSince] = ROW_PINS.map(pinOf);
        const before = firstAt(pinBefore, [{kind: 'summary-v1.json', state: read<unknown>('summary-v1.json')}]);
        const since = firstAt(pinSince, read<unknown[]>('summary-v2.json').map((row, r) => ({kind: `summary-v2.json row ${r}`, state: row})));
        for (const at of [...before, ...since]) {
            expect(migrateSummary(at.whole), `${at.kind}, as stored`).not.toBeNull();
            expect(migrateSummary(mistyped(at)), said(at)).toBeNull();
        }
        // Every place either shape takes a value at, by its pin.
        expect([unstood(pinBefore, before), unstood(pinSince, since)]).toEqual([[], []]);
        expect([pinBefore.places.length, pinSince.places.length]).toEqual([34, 33]);
        expect([before.length, since.length]).toEqual([45, 46]);
        expect([typesOf(before), typesOf(since)]).toEqual([{number: 37, boolean: 5, string: 3}, {number: 36, boolean: 5, string: 5}]);
        expect(since.map(({place}) => place)).toEqual(expect.arrayContaining(['players[].net', 'players[].shown', 'players[].pid', 'players[].seenBy[0]', 'log[].auto', 'truncated']));
    });
});
