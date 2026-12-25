// Reading a stored state back. A version 3 state comes back as the same object. A version 2 state —
// what every table open across the deploy holds — is checked against version 2's own frozen shape
// and stepped (migrate.v2ToV3: the number, and nothing else). The version 1 fixture — a hand on the
// flop with a pre-action set, a request waiting, a player leaving and another just seated, written
// by the version 1 engine and kept as JSON — is stepped to version 2 (migrate.v1ToV2), then to 3,
// and plays on. A state from a newer version, one missing a field or with a field of the wrong shape
// (of any version), and anything that is not a state come back null. Version 3's shape takes every
// variant — the chicken id beside the three that are dealt — every board count and the 'discard'
// phase. Versions 1 and 2 keep the lists and limits they had, written out below as the test's own,
// so neither is read by a list that has grown since: a state labelled 2 that holds the new id or a
// hand of five was never version 2's, and is refused — by version 2's own shape (migrate.fitsVersion),
// not only by the live shape's check after the step — and the reader's source is held to it: nothing
// above its live schema names a list of the config's. What the steps make of an old state is checked
// as version 3 before it is handed back, and that check is no frozen shape's over again: version 1's
// shape takes a run of four cards, a board of two and a pot nobody won, which no step can mend, and
// the last check alone refuses them. A PokerHand row's summary written before version 2 reads as
// today's (migrateSummary); a row carries no version and reads by the live lists.

import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {STATE_VERSION} from '@/lib/poker-night/config';
import {createTable, reduce} from '@/lib/poker-night/engine';
import {conservation} from '@/lib/poker-night/ledger';
import {fitsVersion, migrateState, migrateSummary, v1ToV2, v2ToV3} from '@/lib/poker-night/migrate';
import {paidParts, seatShares} from '@/lib/poker-night/pots';
import {unreadableKind, unreadRefusal} from '@/lib/poker-night/room-doc';
import type {HandSummary, TableState} from '@/lib/poker-night/types';
import {historyView} from '@/lib/poker-night/views';
import {actBy, cards, checkInvariants, deal, deepFreeze, moves, nowOf, ok, T0, table, X} from './fixtures';
import stored from './fixtures/state-v1.json';
import storedShowdown from './fixtures/state-v1-showdown.json';
import storedSummary from './fixtures/summary-v1.json';
import {FOLDED_ON_RIVER, lastMove, played, SIDE_POT_APART, THIRD_BOARD_WINS, type ChickenScript} from './chicken-hands';

const fixture = (): Record<string, unknown> => structuredClone(stored) as Record<string, unknown>;

// Version 1's other state: a table in its results pause, three pots paid at a showdown.
const paidFixture = (): Record<string, unknown> => structuredClone(storedShowdown) as Record<string, unknown>;

// A version 3 state of the current engine's own making: a hand on the flop.
const current = (): TableState => moves(deal(table({0: 1000, 1: 1000, 2: 1000}, {lastBigBlind: 0}), {board: '2c7d9s3s4c'}), {kind: 'call'}, {kind: 'call'}, X);

// That hand checked down: complete, three hands shown and one pot paid.
const shownDown = (): TableState => moves(current(), X, X, X, X, X, X, X, X, X);

// A state as a table of another version holds it: a copy under that version's label.
const labelled = (s: TableState, v: number): Record<string, unknown> => ({...structuredClone(s), v});

// The reader's verdict on a state labelled 1, 2 or 3, held to that version's own shape: a state is
// read when, and only when, the shape of its version takes it. For a version below the live one that
// says two things. The frozen shape itself refuses what was never its version's — the reader also
// checks an old state against the live shape once it is stepped, and while the two shapes are alike
// that second check would hide a frozen one grown too wide. And the steps bring the state that
// shape took to a valid one of today's. Of version 2 that holds for every state its shape takes,
// while the two shapes say the same. Of version 1 it holds only for the states handed here: its
// shape is looser than its steps can mend (a run short of five cards, a board of one or two, a pot
// nobody won), and a state like that is read without this helper, in the test of the reader's last
// check below.
const read = (raw: unknown, what = 'the state'): TableState | null => {
    const v = (raw as {v?: unknown}).v;
    if (v !== 1 && v !== 2 && v !== 3) throw new Error(`read() takes a state labelled 1, 2 or 3, not ${String(v)}`);
    const out = migrateState(raw);
    expect(fitsVersion(v, raw), `${what}, by version ${v}'s own shape`).toBe(out !== null);
    return out;
};

// ── versions 1 and 2's own lists and limits ──

// What the frozen shapes are held to, as literals: lib/poker-night/config's lists grow (a game, a
// look, a wider range) and these go on saying what versions 1 and 2 could hold.
const SCENES = ['casino-classic', 'midnight-lounge', 'neon-city', 'beach-sunset', 'deep-space', 'log-cabin', 'garden-party', 'my-theme'];
const FELTS = ['emerald', 'royal-blue', 'burgundy', 'charcoal', 'violet', 'teal', 'tangerine', 'rose'];
const NAME_MAX = 40;

// The top and the bottom of every range a config has, with the rules between its fields at their
// edge too (the blinds equal, the ante a whole big blind, a buy-in of one big blind), and the table
// the lobby starts. Version 1's configs are these without a game.
const TOP = {
    seats: 9, smallBlind: 100_000, bigBlind: 100_000, ante: 100_000, buyInMin: 10_000_000, buyInMax: 10_000_000, rebuys: 'approve', maxRebuys: 20,
    turnSeconds: 120, pauseSeconds: 15, sitOutAfter: 5, variant: 'plo', boards: 3,
};
const BOTTOM = {
    seats: 2, smallBlind: 1, bigBlind: 1, ante: 0, buyInMin: 1, buyInMax: 1, rebuys: 'off', maxRebuys: 1,
    turnSeconds: 15, pauseSeconds: 3, sitOutAfter: 1, variant: 'holdem', boards: 1,
};
const START = {
    seats: 8, smallBlind: 10, bigBlind: 20, ante: 0, buyInMin: 2000, buyInMax: 2000, rebuys: 'approve', maxRebuys: null,
    turnSeconds: 30, pauseSeconds: 5, sitOutAfter: 2, variant: 'holdem', boards: 1,
};

type Fields = Record<string, unknown>;

const gameless = (config: Fields): Fields => Object.fromEntries(Object.entries(config).filter(([key]) => key !== 'variant' && key !== 'boards'));
const emptySeats = (config: Fields): null[] => Array.from({length: Number(config.seats)}, () => null);

// A table nobody has sat at yet, holding `config` (and `settings`) under the label `v`: as many seats
// as the config says, so nothing but the config's or the settings' own shape can refuse it.
const tableWith = (config: Fields, v: 2 | 3, settings?: Fields): Fields => {
    const s = createTable({hostPid: 'p0', at: T0});
    return {...s, v, config, settings: settings ?? s.settings, seats: emptySeats(config)};
};

// The same at version 1: the fixture between hands, with a config that names no game.
const tableV1With = (config: Fields, settings?: Fields): Fields => {
    const s = fixture();
    return {...s, config: gameless(config), settings: settings ?? s.settings, seats: emptySeats(config), hand: null};
};

describe('migrateState', () => {
    it('hands a version 3 state back as it is', () => {
        expect(STATE_VERSION).toBe(3);
        const s = current();
        expect(s.v).toBe(3);
        expect(read(s)).toBe(s);
        expect(read(JSON.parse(JSON.stringify(s)))).toEqual(s);
    });

    it('steps a version 2 state to version 3 by its number alone', () => {
        const s = current();
        // Frozen: the step writes nothing into what it was handed.
        const raw = deepFreeze(labelled(s, 2));
        const next = read(raw)!;
        expect(next).not.toBeNull();
        expect(next).not.toBe(raw);
        expect(next).toStrictEqual(v2ToV3(raw as never));
        // Nothing but the number moved: every field deep-equal, and key for key in the order stored
        // (a config's key order is part of the engine's sameJson check) — so the stepped state is
        // the engine's own version 3 one to the byte.
        expect(next).toStrictEqual({...raw, v: 3});
        expect(JSON.stringify(next)).toBe(JSON.stringify(s));
        // Version 3 through and through: read again it is the same object, and it plays on.
        expect(read(next)).toBe(next);
        checkInvariants(next);
        const on = moves(next, X, X, X);
        expect(on.hand!.street).toBe('turn');
        expect(conservation(on).ok).toBe(true);
    });

    it('steps a version 1 state through version 2 to version 3, ready to play on', () => {
        const raw = fixture();
        const s = read(raw)!;
        expect(s).not.toBeNull();
        expect(s).not.toBe(raw);
        // The step to version 2 is what it was — and what it makes is version 2's, by version 2's own
        // shape — and the step from there moves the number alone.
        const two = v1ToV2(raw as never);
        expect(two.v).toBe(2);
        expect(fitsVersion(2, two)).toBe(true);
        expect(s).toEqual({...two, v: 3});
        expect(s.v).toBe(3);
        // The config gains its game last, as DEFAULT_CONFIG has it; the policy keeps its meaning.
        expect(Object.keys(s.config).slice(-2)).toEqual(['variant', 'boards']);
        expect(s.config).toMatchObject({variant: 'holdem', boards: 1, rebuys: 'approve'});
        expect(s.seats.filter((seat) => seat !== null).every((seat) => seat!.leaveAfter === false)).toBe(true);
        expect([s.noAsks, s.askCooldowns]).toEqual([[], []]);
        // The hand: its game, its one board as a run and a board, nothing thrown away, no asks.
        const hand = s.hand!;
        const old = (raw as {hand: {deck: number[]; board: number[]}}).hand;
        expect(hand).toMatchObject({variant: 'holdem', deck: [old.deck], boards: [old.board], discards: [], asks: []});
        expect(hand).not.toHaveProperty('board');
        // Ledger times in seconds.
        const rows = (raw as {ledger: {events: number[][]}[]}).ledger;
        s.ledger.forEach((row, i) => expect(row.events.map((e) => e[0])).toEqual(rows[i].events.map((e) => Math.floor(e[0] / 1000))));
        checkInvariants(s);
        expect(s.hand!.street).toBe('flop');
        const actor = s.seats[s.hand!.actor!]!.pid;
        const r = reduce(s, actBy(s, actor, {kind: 'call'}));
        expect(r.ok).toBe(true);
        const next = moves(r.ok ? r.state : s, X);
        expect(conservation(next).ok).toBe(true);
        // The stepped state is version 3 through and through: read again, it is the same object.
        expect(read(s)).toBe(s);
    });

    it('reads version 1\'s rebuys "auto" as "approve": the host approves buys once a hand is dealt', () => {
        const raw = fixture() as {config: {rebuys: string}};
        raw.config.rebuys = 'auto';
        expect(read(raw)!.config.rebuys).toBe('approve');
        raw.config.rebuys = 'off';
        expect(read(raw)!.config.rebuys).toBe('off');
    });

    it('survives the round trip a database makes', () => {
        const s = read(fixture())!;
        expect(read(JSON.parse(JSON.stringify(s)))).toEqual(s);
    });

    it('closes no table over a field no version defines: every version\'s shape takes a state that carries one, and the steps carry it on', () => {
        // No engine wrote one, and no shape is strict about the state's own fields (a config, a
        // room's settings and, from version 2, a request are): refusing it would close a table for
        // good over a field that harms nothing.
        for (const state of [fixture(), labelled(current(), 2), current()]) {
            expect(read({...state, memo: 'kept'}), `version ${String(state.v)}`).toMatchObject({v: 3, memo: 'kept'});
        }
    });

    it('checks what the steps made as version 3: a version 1 state its own shape takes and no step can mend is refused', () => {
        // Version 1's shape is looser than the engine that wrote under it: a hand's one run and its
        // board are any five cards or fewer, and a pot's winners and shares any two lists. A step
        // keeps what it is handed, so such a state comes out with a run short of five cards, a board
        // no street deals or a part of a pot that nobody won, and the check of the stepped state —
        // the reader's last — is alone in refusing it, version 1's own shape having taken it. (Read
        // without read(), whose rule is that the shape's verdict is the reader's.)
        type Old = {hand: {deck: number[]; board: number[]; result: {pots: {winners: number[]; shares: number[]}[]} | null}};
        const bent: [string, () => Record<string, unknown>, (s: Old) => void][] = [
            ['a run of four cards', fixture, (s) => {
                s.hand.deck.pop();
            }],
            ['a board of two cards', fixture, (s) => {
                s.hand.board.pop();
            }],
            ['a pot nobody won', paidFixture, (s) => {
                s.hand.result!.pots[0].winners = [];
                s.hand.result!.pots[0].shares = [];
            }],
            ['a share with no winner to take it', paidFixture, (s) => {
                s.hand.result!.pots[0].shares.push(0);
            }],
        ];
        for (const [what, from, bend] of bent) {
            expect(read(from()), `${what}, unbent`).not.toBeNull();
            const raw = from();
            bend(raw as unknown as Old);
            expect(fitsVersion(1, raw), what).toBe(true);
            // What the steps make of it is no version's.
            const two = v1ToV2(structuredClone(raw) as never);
            expect(fitsVersion(2, two), what).toBe(false);
            expect(fitsVersion(3, v2ToV3(two)), what).toBe(false);
            // So it is never dealt on as it is: the reader refuses it, and the room closes the table.
            expect(migrateState(raw), what).toBeNull();
            expect(unreadableKind(raw), what).toBe('broken');
        }
    });

    it('takes every game, board count and the throw-away phase in the stored shape', () => {
        const s = structuredClone(current());
        s.config = {...s.config, variant: 'plo', boards: 3};
        const hand = s.hand!;
        hand.variant = 'plo';
        hand.seats.forEach((p, k) => {
            p.hole = cards(['AhAdKhKd', 'QhQdJhJd', 'ThTd9h9d'][k]);
        });
        hand.deck = [cards('2c7d9s3s4c'), cards('2s7s9c3c4d'), cards('5c5d5h5s6c')];
        hand.boards = hand.deck.map((run) => run.slice(0, 3));
        expect(read(s)).toBe(s);
        const t = structuredClone(current());
        t.config = {...t.config, variant: 'triple-t'};
        t.hand!.phase = 'discard';
        t.hand!.discards = [[0, 51]];
        expect(read(t)).toBe(t);
        // Version 2's own shape took each of them: under its label, each steps to the same state.
        expect(read(labelled(s, 2))).toStrictEqual(s);
        expect(read(labelled(t, 2))).toStrictEqual(t);
    });

    it('takes the chicken id at version 3, in a config and in a hand, and refuses a state labelled 2 that holds it', () => {
        // In a config — on three boards, the count the rules table gives the game — and in a hand,
        // which keeps its own game.
        const config = structuredClone(current());
        config.config = {...config.config, variant: 'chicken', boards: 3};
        expect(read(config)).toBe(config);
        const inHand = structuredClone(current());
        inHand.hand!.variant = 'chicken';
        expect(read(inHand)).toBe(inHand);
        // Version 2 never wrote it: its own shape refuses either. Under that label the state is
        // unreadable — which closes the table — and never "newer", which a reload would cure.
        for (const s of [config, inHand]) {
            const raw = labelled(s, 2);
            expect(fitsVersion(2, raw)).toBe(false);
            expect(read(raw)).toBeNull();
            expect(unreadableKind(raw)).toBe('broken');
        }
        // A shape takes its own label alone: the same states, and no other version's.
        expect([1, 2, 3].map((v) => fitsVersion(v as 1 | 2 | 3, config))).toEqual([false, false, true]);
        expect([1, 2, 3].map((v) => fitsVersion(v as 1 | 2 | 3, labelled(current(), 2)))).toEqual([false, true, false]);
        expect([1, 2, 3].map((v) => fitsVersion(v as 1 | 2 | 3, fixture()))).toEqual([true, false, false]);
    });

    it('holds a chicken config to its three boards at version 3, and version 2 to no chicken config at all', () => {
        const chicken = (boards: number, seats = START.seats): Fields => ({...START, seats, variant: 'chicken', boards});
        // On three boards the live shape takes it, at eight seats and at nine (51 cards)...
        const eight = tableWith(chicken(3), 3);
        expect(read(eight)).toBe(eight);
        const nine = tableWith(chicken(3, 9), 3);
        expect(read(nine)).toBe(nine);
        // ...and on one or two it was never a chicken table's: the state is unreadable.
        for (const boards of [1, 2, 4]) {
            const raw = tableWith(chicken(boards), 3);
            expect(read(raw), String(boards)).toBeNull();
            expect(unreadableKind(raw), String(boards)).toBe('broken');
        }
        // Version 2 never had the game: its own frozen shape refuses it on any board count.
        for (const boards of [1, 2, 3]) {
            const raw = tableWith(chicken(boards), 2);
            expect(fitsVersion(2, raw), String(boards)).toBe(false);
            expect(read(raw), String(boards)).toBeNull();
        }
        // The games the two versions share keep the board counts they had in both.
        for (const [variant, boards, fits] of [['plo', 3, true], ['holdem', 1, true], ['triple-t', 1, true], ['holdem', 2, false], ['triple-t', 3, false]] as const) {
            for (const v of [2, 3] as const) {
                expect(fitsVersion(v, tableWith({...START, variant, boards}, v)), `version ${v}: ${variant} on ${boards}`).toBe(fits);
            }
        }
    });

    it('keeps a hand at two to four cards, held or shown, in a state labelled 2 or 3', () => {
        // Four cards a hand, as PLO deals them.
        const plo = deal(table({0: 1000, 1: 1000, 2: 1000}, {lastBigBlind: 0, config: {variant: 'plo'}}));
        expect(plo.hand!.seats.map((p) => p.hole.length)).toEqual([4, 4, 4]);
        expect(read(labelled(plo, 2))).toStrictEqual(plo);
        // A fifth, from the cards nobody holds, and one card alone.
        const out = new Set([...plo.hand!.deck.flat(), ...plo.hand!.seats.flatMap((p) => p.hole)]);
        const spare = Array.from({length: 52}, (_, card) => card).find((card) => !out.has(card))!;
        const five = structuredClone(plo);
        five.hand!.seats[0].hole.push(spare);
        const one = structuredClone(plo);
        one.hand!.seats[0].hole = one.hand!.seats[0].hole.slice(0, 1);
        // A hand shown, the same: four cards read, five and one do not.
        const shown = (count: number): TableState => {
            const s = structuredClone(shownDown());
            s.hand!.result!.hands[0].cards = [...plo.hand!.seats[0].hole, spare].slice(0, count);
            return s;
        };
        expect(shownDown().hand!.result!.hands.map((h) => h.cards.length)).toEqual([2, 2, 2]);
        expect(read(labelled(shown(4), 2))).toStrictEqual(shown(4));
        // Whatever a later version deals, a state under these labels never held five: each version's
        // own shape says so.
        for (const v of [2, 3] as const) {
            for (const s of [five, one, shown(5), shown(1)]) {
                expect(fitsVersion(v, labelled(s, v)), `version ${v}`).toBe(false);
                expect(read(labelled(s, v)), `version ${v}`).toBeNull();
            }
        }
    });

    it('holds versions 1 and 2 to config ranges of their own: both ends of each taken, a step past either refused', () => {
        for (const [edge, step] of [[TOP, 1], [BOTTOM, -1]] as const) {
            // Version 2's steps to the same config under version 3; version 1's, which names no
            // game, to Texas hold'em on one board.
            expect(read(tableWith(edge, 2))).toStrictEqual(tableWith(edge, 3));
            expect(read(tableV1With(edge))?.config).toStrictEqual({...gameless(edge), variant: 'holdem', boards: 1});
            for (const [key, value] of Object.entries(edge)) {
                if (typeof value !== 'number') continue;
                const past = {...edge, [key]: value + step};
                expect(read(tableWith(past, 2), `version 2: ${key} ${value + step}`)).toBeNull();
                if (key in gameless(edge)) expect(read(tableV1With(past), `version 1: ${key} ${value + step}`)).toBeNull();
            }
        }
    });

    it('holds versions 1 and 2 to the rules between a config\'s fields, and version 2 to its three games', () => {
        const at2 = (patch: Fields) => read(tableWith({...START, ...patch}, 2), `version 2: ${JSON.stringify(patch)}`);
        const at1 = (patch: Fields) => read(tableV1With({...START, ...patch}), `version 1: ${JSON.stringify(patch)}`);
        // At their edges: the blinds equal, the ante a whole big blind, a buy-in of one big blind and
        // of five hundred, a limit on rebuys or none.
        for (const patch of [{}, {smallBlind: 20}, {ante: 20}, {buyInMin: 20, buyInMax: 20}, {buyInMin: 20, buyInMax: 10_000}, {maxRebuys: 3}]) {
            expect(at2(patch), JSON.stringify(patch)).toStrictEqual(tableWith({...START, ...patch}, 3));
            expect(at1(patch), JSON.stringify(patch)).not.toBeNull();
        }
        // Past them: a big blind under the small one, an ante over the big blind, a buy-in under one
        // big blind, a cap under the buy-in or a chip over five hundred big blinds; half a second; a
        // field gone, and one nobody defined.
        const {pauseSeconds: pause, ...noPause} = START;
        expect(pause).toBe(5);
        for (const patch of [{bigBlind: 9}, {smallBlind: 21}, {ante: 21}, {buyInMin: 19}, {buyInMax: 1999}, {buyInMin: 20, buyInMax: 10_001}, {turnSeconds: 30.5}, {bombPot: true}]) {
            expect(at2(patch), JSON.stringify(patch)).toBeNull();
            expect(at1(patch), JSON.stringify(patch)).toBeNull();
        }
        expect(read(tableWith(noPause, 2))).toBeNull();
        expect(read(tableV1With(noPause))).toBeNull();
        // Version 2's games: its three, more than one board in PLO alone, and no game it never knew.
        for (const patch of [{variant: 'plo'}, {variant: 'plo', boards: 2}, {variant: 'plo', boards: 3}, {variant: 'triple-t'}]) {
            expect(at2(patch), JSON.stringify(patch)).toStrictEqual(tableWith({...START, ...patch}, 3));
        }
        // A fourth board in PLO, at this table's eight seats, would still be a deck's fifty-two cards:
        // it is the count of boards that refuses it.
        for (const patch of [
            {boards: 2}, {variant: 'triple-t', boards: 2}, {variant: 'triple-t', boards: 3}, {variant: 'omaha'}, {variant: 'chicken'},
            {boards: 4}, {variant: 'plo', boards: 4}, {variant: 'plo', boards: 0},
        ]) {
            expect(at2(patch), JSON.stringify(patch)).toBeNull();
        }
        // The third rebuy policy was version 1's alone.
        expect(at1({rebuys: 'auto'})?.config.rebuys).toBe('approve');
        expect(at2({rebuys: 'auto'})).toBeNull();
        expect(at1({rebuys: 'sometimes'})).toBeNull();
    });

    it('holds versions 1 and 2 to the looks and the length of name they had', () => {
        const look = {name: 'Friday night', scene: 'casino-classic', felt: 'emerald', throwables: true, locked: false, showToFriends: false};
        const at2 = (settings: Fields) => read(tableWith(START, 2, settings), `version 2: ${JSON.stringify(settings)}`);
        const at1 = (settings: Fields) => read(tableV1With(START, settings), `version 1: ${JSON.stringify(settings)}`);
        const worn = [
            ...SCENES.map((scene) => ({...look, scene})), ...FELTS.map((felt) => ({...look, felt})),
            {...look, name: ''}, {...look, name: 'n'.repeat(NAME_MAX)}, {...look, throwables: false, locked: true, showToFriends: true},
        ];
        for (const settings of worn) {
            expect(at2(settings), JSON.stringify(settings)).toStrictEqual(tableWith(START, 3, settings));
            expect(at1(settings)?.settings, JSON.stringify(settings)).toStrictEqual(settings);
        }
        const {locked, ...noLock} = look;
        expect(locked).toBe(false);
        for (const settings of [{...look, scene: 'moon'}, {...look, felt: 'gold'}, {...look, name: 'n'.repeat(NAME_MAX + 1)}, {...look, sound: true}, noLock]) {
            expect(at2(settings), JSON.stringify(settings)).toBeNull();
            expect(at1(settings), JSON.stringify(settings)).toBeNull();
        }
    });

    it('refuses a newer version, a missing or misshapen field of either version, and anything else', () => {
        // A state a newer deploy wrote is "newer": a reload, never a close.
        const newer = {...current(), v: 4};
        expect(migrateState(newer)).toBeNull();
        expect(unreadableKind(newer)).toBe('newer');
        expect(unreadRefusal(unreadableKind(newer))).toBe('reload');
        expect(migrateState({...current(), v: 99})).toBeNull();
        expect(migrateState({...fixture(), v: 0})).toBeNull();
        const missing = fixture();
        delete missing.ledger;
        expect(read(missing)).toBeNull();
        const wrong = fixture() as unknown as TableState;
        wrong.seats[0]!.stack = -5;
        expect(read(wrong)).toBeNull();
        const fraction = fixture() as unknown as TableState;
        fraction.hand!.seats[0].committed = 1.5;
        expect(read(fraction)).toBeNull();
        const short = fixture() as unknown as TableState;
        short.seats.pop();
        expect(read(short)).toBeNull();
        // Version 1 dealt two cards a hand, and only two.
        type HandOfV1 = {hand: {deck: number[]; seats: {hole: number[]}[]}};
        const dealt = fixture() as unknown as HandOfV1;
        const held = new Set([...dealt.hand.deck, ...dealt.hand.seats.flatMap((p) => p.hole)]);
        const third = fixture() as unknown as HandOfV1;
        third.hand.seats[0].hole.push(Array.from({length: 52}, (_, card) => card).find((card) => !held.has(card))!);
        expect(third.hand.seats[0].hole).toHaveLength(3);
        expect(read(third)).toBeNull();
        const alone = fixture() as unknown as HandOfV1;
        alone.hand.seats[0].hole.pop();
        expect(read(alone)).toBeNull();
        // Nor had it a throw-away for a hand to be in — a phase version 3 would read — or a hand of
        // one player.
        const throwing = fixture() as unknown as {hand: {phase: string}};
        throwing.hand.phase = 'discard';
        expect(read(throwing)).toBeNull();
        const lone = fixture() as unknown as HandOfV1;
        lone.hand.seats.length = 1;
        expect(read(lone)).toBeNull();
        // A version 1 state with a version 2 field's shape, and the other way round.
        const v1Config = fixture() as {config: Record<string, unknown>};
        expect(read({...v1Config, config: {...v1Config.config, variant: 'holdem'}})).toBeNull();
        const v1Board = structuredClone(current()) as unknown as {hand: {boards: unknown}};
        v1Board.hand.boards = [1, 2, 3];
        expect(read(v1Board)).toBeNull();
        const uneven = structuredClone(current());
        uneven.hand!.deck.push(cards('AsKsQsJsTs'));
        expect(read(uneven)).toBeNull();
        uneven.hand!.boards.push([]);
        expect(read(uneven)).toBeNull();
        const badAnswer = structuredClone(current());
        badAnswer.hand!.asks.push([0, 1, 100, 9]);
        expect(read(badAnswer)).toBeNull();
        const badPot = structuredClone(shownDown());
        expect(badPot.hand!.phase).toBe('complete');
        badPot.hand!.result!.pots[0].shares = [[1, 2, 3, 4]];
        expect(read(badPot)).toBeNull();
        const noVariant = structuredClone(current()) as unknown as {config: Record<string, unknown>};
        delete noVariant.config.variant;
        expect(read(noVariant)).toBeNull();
        for (const junk of [null, undefined, 1, 'state', [], {v: 1}, {v: 2}, {v: 3}, {v: 4}, {v: '3'}]) expect(migrateState(junk)).toBeNull();
        for (const junk of [null, undefined, 1, 'state', [], {v: 1}, {v: 2}, {v: 3}]) expect([1, 2, 3].some((v) => fitsVersion(v as 1 | 2 | 3, junk))).toBe(false);
    });

    it('refuses under version 2\'s label every misshapen field it refuses under version 3\'s', () => {
        type Loose = {
            seats: ({stack: number} | null)[]; ledger?: unknown; requests: Record<string, unknown>[];
            hand: Record<string, unknown> & {seats: {committed: number}[]; deck: number[][]; boards: unknown[]; discards: number[][]; asks: number[][]};
        };
        const bent: [string, (s: Loose) => void][] = [
            ['no ledger', (s) => {
                delete s.ledger;
            }],
            ['a stack below nothing', (s) => {
                s.seats[0]!.stack = -5;
            }],
            ['half a chip', (s) => {
                s.hand.seats[0].committed = 1.5;
            }],
            ['a seat fewer than the config says', (s) => {
                s.seats.pop();
            }],
            ['a board as version 1 kept it', (s) => {
                s.hand.boards = [1, 2, 3];
            }],
            ['a run with no board', (s) => {
                s.hand.deck.push(cards('AsKsQsJsTs'));
            }],
            ['a fourth board', (s) => {
                s.hand.deck.push(cards('AsKsQsJsTs'), cards('AhKhQhJhTh'), cards('AdKdQdJdTd'));
                s.hand.boards = s.hand.deck.map((run) => run.slice(0, 3));
            }],
            ['two cards of a flop', (s) => {
                s.hand.boards = s.hand.deck.map((run) => run.slice(0, 2));
            }],
            // Refused, not thrown: a hand with no run and no board has no first board to measure.
            ['no run and no board', (s) => {
                s.hand.deck = [];
                s.hand.boards = [];
            }],
            ['a run of four cards', (s) => {
                s.hand.deck[0].pop();
            }],
            ['a hand of one player', (s) => {
                s.hand.seats.length = 1;
            }],
            // A card thrown away is its seat and the one card: the pair, no shorter and no longer.
            ['a seat that threw no card', (s) => {
                s.hand.discards.push([0]);
            }],
            ['a seat that threw two cards', (s) => {
                s.hand.discards.push([0, 51, 50]);
            }],
            ['a request with a field nobody defined', (s) => {
                s.requests.push({pid: 'p1', amount: 100, at: T0, note: 'soon'});
            }],
            ['an answer past the five an ask can hold', (s) => {
                s.hand.asks.push([0, 1, 100, 5]);
            }],
            ['a phase nothing deals', (s) => {
                s.hand.phase = 'draw';
            }],
            ['a street past the river', (s) => {
                s.hand.street = 'showdown';
            }],
            ['a status no table has', (s) => {
                (s as unknown as {status: string}).status = 'archived';
            }],
        ];
        for (const [what, bend] of bent) {
            for (const v of [2, 3]) {
                const raw = labelled(current(), v);
                expect(read(structuredClone(raw), `${what}, unbent`)).not.toBeNull();
                bend(raw as unknown as Loose);
                expect(read(raw, what), `${what}, version ${v}`).toBeNull();
            }
        }
        // The last answer an ask can hold is taken, at either.
        for (const v of [2, 3]) {
            const raw = labelled(current(), v) as unknown as Loose;
            raw.hand.asks.push([0, 1, 100, 4]);
            expect(read(raw), `version ${v}`).not.toBeNull();
        }
        // So is a request as it is kept — who asks, for how much, and when — and a card thrown away
        // as its pair.
        for (const v of [2, 3]) {
            const raw = labelled(current(), v) as unknown as Loose;
            raw.requests.push({pid: 'p1', amount: 100, at: T0});
            raw.hand.discards.push([0, 51]);
            expect(read(raw), `version ${v}`).not.toBeNull();
        }
        // A pot's parts and their shares, one list a part: three at most, and no part without a winner.
        for (const v of [2, 3]) {
            const pots = (bend: (pot: {winners: number[][]; shares: number[][]}) => void): Record<string, unknown> => {
                const raw = labelled(shownDown(), v);
                bend((raw as unknown as {hand: {result: {pots: {winners: number[][]; shares: number[][]}[]}}}).hand.result.pots[0]);
                return raw;
            };
            expect(read(pots(() => undefined)), `version ${v}`).not.toBeNull();
            expect(read(pots((pot) => {
                pot.shares = [[1, 2, 3, 4]];
            })), `version ${v}`).toBeNull();
            expect(read(pots((pot) => {
                pot.winners = [[0], [0], [0], [0]];
                pot.shares = [[15], [15], [15], [15]];
            })), `version ${v}`).toBeNull();
            expect(read(pots((pot) => {
                pot.winners = [[]];
                pot.shares = [[]];
            })), `version ${v}`).toBeNull();
        }
    });
});

// Version 2's frozen shape on two values a version 2 table can hold and no committed baseline does.
// The baselines (fixtures/state-v2-corpus.json and state-v2-showdown.json, ./fixtures-v2.test.ts) are
// what the frozen shape is held to, and they are never written again — so what they happen to stop
// short of is held here. Of the corpus's 47 cards thrown away the highest seat is 6, and of its 45
// paid parts none has more than two winners (the showdown's nine have one each, and it throws no
// card away). A nine-seat Triple T table throws from seats 7 and 8, and a board three players tie on
// pays three: a frozen shape narrowed to what the baselines show would still read every one of them,
// and would close those tables at the deploy. Each value is bent into a stored state, with all that
// names the seat or follows from the shares moved with it — so the value alone is what a narrowed
// shape could refuse — and each is dealt by the engine besides, so it is a value a table holds and
// not only one a shape takes.
describe('version 2, on what a table can hold and no baseline does', () => {
    type StoredV2 = Omit<TableState, 'v'> & {v: 2};
    const baseline = <T>(name: string): T => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8')) as T;
    const corpus = (): {kind: string; state: StoredV2}[] => baseline<{states: {kind: string; state: StoredV2}[]}>('state-v2-corpus.json').states;

    // What stored states hold of the two: the cards thrown away and the highest seat that threw one,
    // the paid parts and the most winners of one.
    const heldBy = (states: readonly StoredV2[]) => {
        const thrown = states.flatMap((s) => s.hand?.discards ?? []);
        const parts = states.flatMap((s) => s.hand?.result?.pots.flatMap((pot) => pot.winners) ?? []);
        return {thrown: thrown.length, topSeat: Math.max(-1, ...thrown.map(([seat]) => seat)), parts: parts.length, mostWinners: Math.max(0, ...parts.map((winners) => winners.length))};
    };

    // A state under version 2's label, read: version 2's own shape takes it, and the reader hands
    // back the same fields under version 3's number.
    const readsAsThree = (raw: object, what: string): TableState => {
        expect(fitsVersion(2, raw), `${what}, by version 2's own shape`).toBe(true);
        const out = migrateState(structuredClone(raw));
        expect(out, what).toEqual({...raw, v: 3});
        return out!;
    };

    // The hand played on by checks alone to its end, every invariant held after each.
    const checkedDown = (state: TableState): TableState => {
        let s = state;
        checkInvariants(s);
        for (let checks = 0; checks < 12 && s.hand!.phase === 'betting'; checks++) {
            s = moves(s, X);
            checkInvariants(s);
        }
        expect(s.hand!.phase).toBe('complete');
        return s;
    };

    // The player in seat `from` sat in the empty seat `to` instead, and with them every place a state
    // names the seat: the table's seat itself, the last big blind, the button, and in the hand its
    // button and blinds, the player's row, who is on the clock, who raised last, the card thrown away
    // and each log line. (A result and an ask name seats too: the table bent here holds neither.)
    const reseated = (state: StoredV2, from: number, to: number): StoredV2 => {
        const s = structuredClone(state);
        const at = (seat: number): number => (seat === from ? to : seat);
        const orNone = (seat: number | null): number | null => (seat === null ? null : at(seat));
        expect([s.seats[to], s.hand!.result, s.hand!.asks]).toEqual([null, null, []]);
        s.seats[to] = s.seats[from];
        s.seats[from] = null;
        s.lastBigBlind = orNone(s.lastBigBlind);
        s.button = orNone(s.button);
        const hand = s.hand!;
        hand.button = at(hand.button);
        hand.smallBlindSeat = at(hand.smallBlindSeat);
        hand.bigBlindSeat = at(hand.bigBlindSeat);
        hand.actor = orNone(hand.actor);
        hand.lastAggressor = orNone(hand.lastAggressor);
        for (const p of hand.seats) p.seat = at(p.seat);
        hand.discards = hand.discards.map(([seat, card]) => [at(seat), card]);
        hand.log = hand.log.map(([seat, ...rest]) => [at(seat), ...rest]);
        return s;
    };

    it('is held by baselines that stop short of both: no card thrown away from a seat past 6, no part with three winners', () => {
        expect(heldBy(corpus().map((entry) => entry.state))).toEqual({thrown: 47, topSeat: 6, parts: 45, mostWinners: 2});
        expect(heldBy([baseline<StoredV2>('state-v2-showdown.json')])).toEqual({thrown: 0, topSeat: -1, parts: 9, mostWinners: 1});
    });

    it("takes a card thrown away from seat 7 and from seat 8: the corpus's nine-seat Triple T table, its big blind sat there", () => {
        // The corpus's one Triple T table of nine seats: closing, its fifth hand heads-up before the
        // flop with both cards thrown away, the big blind in seat 3 to act and seats 7 and 8 empty.
        const nine = corpus().filter(({state}) => state.config.seats === 9 && state.hand?.variant === 'triple-t');
        expect(nine.map((entry) => entry.kind)).toEqual(['closing']);
        const raw = nine[0].state;
        expect(raw.seats.map((seat) => seat?.pid ?? null)).toEqual([null, null, null, 'p0', null, 'p4', 'p2', null, null]);
        expect(raw.hand).toMatchObject({variant: 'triple-t', phase: 'betting', button: 5, smallBlindSeat: 5, bigBlindSeat: 3, actor: 3, discards: [[3, 20], [5, 4]]});
        expect(raw.hand!.seats.map((p) => [p.seat, p.pid])).toEqual([[3, 'p0'], [5, 'p4']]);
        // As stored it reads, and checked down the big blind's queen wins the 240 and the table closes.
        const asStored = checkedDown(readsAsThree(raw, 'the table as stored'));
        expect(asStored.hand!.result!.pots).toEqual([{amount: 240, eligible: [3, 5], winners: [[3]], shares: [[240]]}]);
        expect(asStored.status).toBe('closed');
        for (const to of [7, 8]) {
            const bent = reseated(raw, 3, to);
            expect(bent.seats.map((seat) => seat?.pid ?? null)).toEqual([null, null, null, null, null, 'p4', 'p2', ...(to === 7 ? ['p0', null] : [null, 'p0'])]);
            expect(bent.hand).toMatchObject({button: 5, smallBlindSeat: 5, bigBlindSeat: to, actor: to, discards: [[to, 20], [5, 4]]});
            // Nothing else moved: sat back in seat 3, it is the stored table again.
            expect(reseated(bent, to, 3)).toEqual(raw);
            // It is a version 2 state still, read as version 3, and the engine plays it on as it
            // plays the stored one: the same hand to the same end, the same chips to the same
            // players (a ledger row names a player, never a seat), the pot to the seat moved.
            const played = checkedDown(readsAsThree(bent, `the big blind in seat ${to}`));
            expect(played.hand!.result!.pots, `seat ${to}`).toEqual([{amount: 240, eligible: [to, 5], winners: [[to]], shares: [[240]]}]);
            expect([played.status, played.ledger], `seat ${to}`).toEqual(['closed', asStored.ledger]);
        }
    });

    it("takes a part of a pot paid to three winners: the corpus's three boards won apart, board 1 tied three ways with its shares", () => {
        // PLO on three boards, checked down: a pot of 60, each board's 20 to a different player.
        const apart = corpus().filter((entry) => entry.kind === 'boards-apart');
        expect(apart).toHaveLength(1);
        const raw = apart[0].state;
        expect(raw.hand!.result!.pots).toEqual([{amount: 60, eligible: [0, 1, 2], winners: [[0], [1], [2]], shares: [[20], [20], [20]]}]);
        expect(raw.hand!.seats.map((p) => [p.seat, p.committed])).toEqual([[0, 20], [1, 20], [2, 20]]);
        expect(raw.seats.slice(0, 3).map((seat) => seat!.stack)).toEqual([1000, 1000, 1000]);
        expect(raw.ledger.map((row) => [row.pid, row.wins, row.biggestWin, row.peakChips])).toEqual([['p0', 1, 20, 1000], ['p1', 1, 20, 1000], ['p2', 1, 20, 1000]]);
        checkInvariants(readsAsThree(raw, 'the table as stored'));
        // Board 1's 20 between all three: 7, 7 and 6, the odd chips to the first two in hand order.
        // Seat 0 then won 7 of the hand where it won 20, seat 1 27 and seat 2 26, and what follows
        // from a share follows it: the stack (980 behind, each having put in 20), the hand's net and
        // the ledger's biggest win and highest stack. (The hands stored beside the pot do not tie on
        // board 1; nothing that reads a state reads a hand's value. The tie as it is dealt is the
        // engine's own, below.)
        const bent = structuredClone(raw);
        const pot = bent.hand!.result!.pots[0];
        pot.winners = [[0, 1, 2], [1], [2]];
        pot.shares = [[7, 7, 6], [20], [20]];
        [7, 27, 26].forEach((won, seat) => {
            bent.seats[seat]!.stack = 980 + won;
            bent.hand!.result!.nets[seat].net = won - 20;
            Object.assign(bent.ledger[seat], {biggestWin: won, peakChips: Math.max(1000, 980 + won)});
        });
        // The shares are the ones that go with those winners — the engine's own split of the pot —
        // and they add up to what each seat's stack and net now say.
        expect(paidParts(pot).map((part) => part.shares)).toEqual(pot.shares);
        expect(seatShares(pot)).toEqual([{seat: 0, share: 7}, {seat: 1, share: 27}, {seat: 2, share: 26}]);
        expect(bent.seats.slice(0, 3).map((seat) => seat!.stack)).toEqual([987, 1007, 1006]);
        expect(bent.hand!.result!.nets).toEqual([{seat: 0, net: -13}, {seat: 1, net: 7}, {seat: 2, net: 6}]);
        // It is a version 2 state still, read as version 3 with every chip accounted for, and the
        // table deals its next hand from those stacks: the small blind from seat 1, the big from 2.
        const three = readsAsThree(bent, 'board 1 tied three ways');
        checkInvariants(three);
        const next = deal(three);
        checkInvariants(next);
        expect([next.hand!.no, next.seats.slice(0, 3).map((seat) => seat!.stack)]).toEqual([2, [987, 997, 986]]);
    });

    it('reads a card thrown away from seats 7 and 8 as the engine deals it: Triple T at nine seats, three of them taken', () => {
        let s = deal(table({0: 1000, 7: 1000, 8: 1000}, {config: {seats: 9, variant: 'triple-t'}, lastBigBlind: 0}));
        for (const p of s.hand!.seats) s = ok(reduce(s, {type: 'discard', by: p.pid, turn: s.turn, card: p.hole[2], at: nowOf(s)}), 'discard');
        checkInvariants(s);
        expect(s.hand).toMatchObject({variant: 'triple-t', phase: 'betting'});
        expect(s.hand!.discards.map(([seat]) => seat)).toEqual([0, 7, 8]);
        // Version 2's engine wrote this state under its own number: the step to 3 moves nothing else.
        expect(readsAsThree(labelled(s, 2), 'the hand under version 2\'s label')).toEqual(s);
    });

    it("reads a part paid to three winners as the engine pays it: a Texas hold'em board that plays for all three still in", () => {
        // Four players, the small blind folding to two calls: 70 in the pot, and a royal flush on the
        // board, which nobody's two cards can better — 24, 23 and 23, the odd chip to the first in
        // hand order.
        const dealt = deal(table({0: 1000, 1: 1000, 2: 1000, 3: 1000}, {lastBigBlind: 0}), {holes: {0: '7h8d', 1: '2h3d', 2: '2c3s', 3: '4h5d'}, board: 'AsKsQsJsTs'});
        const s = moves(dealt, {kind: 'call'}, {kind: 'call'}, {kind: 'fold'}, X, X, X, X, X, X, X, X, X, X);
        checkInvariants(s);
        expect(s.hand!.result!.pots).toEqual([{amount: 70, eligible: [1, 2, 3], winners: [[1, 2, 3]], shares: [[24, 23, 23]]}]);
        expect(readsAsThree(labelled(s, 2), 'the hand under version 2\'s label')).toEqual(s);
    });
});

describe('the frozen shapes', () => {
    it('read nothing of the config: only the live schema, the last in the file, names what it exports', () => {
        const source = readFileSync(fileURLToPath(new URL('../migrate.ts', import.meta.url)), 'utf8');
        // The reader leans on zod, the config and the state's types, and nothing else that could
        // carry a list.
        expect([...source.matchAll(/^import (type )?.* from '([^']+)';$/gm)].map((line) => `${line[1] ?? ''}${line[2]}`))
            .toEqual(['zod', '@/lib/poker-night/config', 'type @/lib/poker-night/types']);
        const config = source.match(/^import \{([^}]+)\} from '@\/lib\/poker-night\/config';$/m)!;
        const names = config[1].split(',').map((name) => name.trim());
        expect(names).toEqual(expect.arrayContaining(['VARIANTS', 'STREETS', 'ASK_ANSWERS', 'GameConfigSchema', 'RoomSettingsSchema']));
        // What every version shares and each frozen version's own schema come first; the live
        // version's is marked, once, and everything that reads the config comes after the mark.
        const [above, ...below] = source.slice(config.index! + config[0].length).split(/^\/\/ ── version \d+, the live one ──$/m);
        expect(below).toHaveLength(1);
        expect(above).toMatch(/v: z\.literal\(1\)[\s\S]*v: z\.literal\(2\)/);
        expect(names.filter((name) => new RegExp(`\\b${name}\\b`).test(above))).toEqual([]);
        expect(names.filter((name) => !new RegExp(`\\b${name}\\b`).test(below[0]))).toEqual([]);
    });
});

describe('migrateSummary', () => {
    it('reads a version 1 summary as today\'s: one board, each pot paid on it, shown hands as their cards', () => {
        const raw = structuredClone(storedSummary) as Record<string, unknown>;
        const s = migrateSummary(raw)!;
        expect(s).not.toBeNull();
        const old = storedSummary as unknown as {board: number[]; pots: {winners: number[]; shares: number[]}[]; players: unknown[]};
        expect(s).toMatchObject({variant: 'holdem', boards: [old.board]});
        expect(s.pots.map((p) => [p.winners, p.shares])).toEqual(old.pots.map((p) => [[p.winners], [p.shares]]));
        expect(s.hands.every((h) => Object.keys(h).sort().join() === 'cards,seat')).toBe(true);
        expect(s.players.every((p) => p.discard === null && p.seenBy.length === 0)).toBe(true);
        expect(s).not.toHaveProperty('board');
        // History reads it like any other.
        expect(historyView(s, null).players.filter((p) => p.hole !== null)).toHaveLength(s.players.filter((p) => p.shown).length);
    });

    it('hands a version 2 summary back as it is, and refuses anything else', () => {
        let state = current();
        let summary: HandSummary | null = null;
        while (state.hand!.phase !== 'complete') {
            const r = reduce(state, actBy(state, state.seats[state.hand!.actor!]!.pid, X, nowOf(state)));
            state = ok(r);
            if (r.ok && r.hands.length > 0) summary = r.hands[0];
        }
        expect(migrateSummary(summary)).toBe(summary);
        expect(migrateSummary(JSON.parse(JSON.stringify(summary)))).toEqual(summary);
        for (const junk of [null, 1, 'x', [], {}, {boards: [[1]]}, {...storedSummary, players: 'none'}]) expect(migrateSummary(junk)).toBeNull();
        // A row carries no version, so it is read by the live list of games: one of a game added
        // since reads back from the commit its id lands, and one of a game nobody knows does not.
        const chicken = {...summary!, variant: 'chicken'};
        expect(migrateSummary(chicken)).toBe(chicken);
        expect(migrateSummary({...summary!, variant: 'stud'})).toBeNull();
    });
});

// A chicken hand as a table holds one after a rollback from the build that deals it
// (./chicken-hands): the state is version 3's, so it reads as it is — mid-play, and complete with
// each pot paid in its one part — and so does the history row the hand leaves.
describe('a stored chicken hand', () => {
    const round = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

    it('reads mid-play as it is, from the stored JSON too, and plays on to the same end', () => {
        const mid = moves(THIRD_BOARD_WINS.start(), ...THIRD_BOARD_WINS.script.slice(0, 6));
        expect(mid.hand).toMatchObject({variant: 'chicken', phase: 'betting', street: 'turn'});
        expect(read(mid)).toBe(mid);
        const back = read(round(mid))!;
        expect(back).toEqual(mid);
        checkInvariants(back);
        expect(moves(back, ...THIRD_BOARD_WINS.script.slice(6))).toEqual(played(THIRD_BOARD_WINS));
    });

    it('reads complete as it is, each pot one part: at a showdown, with a side pot, and won by a fold', () => {
        const parts = (s: TableState) => s.hand!.result!.pots.map((p) => [p.winners, p.shares]);
        for (const [script, pots] of [
            [THIRD_BOARD_WINS, [[[[0]], [[60]]]]],
            [SIDE_POT_APART, [[[[0]], [[300]]], [[[1]], [[400]]]]],
            [FOLDED_ON_RIVER, [[[[0]], [[60]]]]],
        ] as const) {
            const done = played(script);
            expect(done.hand).toMatchObject({variant: 'chicken', phase: 'complete'});
            expect(done.config).toMatchObject({variant: 'chicken', boards: 3});
            expect(parts(done)).toEqual(pots);
            expect(read(done)).toBe(done);
            expect(read(round(done))).toEqual(done);
            expect(conservation(read(round(done))!).ok).toBe(true);
            // Version 2 never held the game: the same state under its label is no version 2 state.
            expect(read(labelled(done, 2))).toBeNull();
        }
    });

    it('reads the history row of a completed chicken hand as it is, its pot in one part', () => {
        // The row the engine writes as the hand completes.
        const rowOf = (script: ChickenScript): HandSummary => {
            const {before, move} = lastMove(script);
            const r = reduce(before, actBy(before, before.seats[before.hand!.actor!]!.pid, move, nowOf(before)));
            if (!r.ok || r.hands.length !== 1) throw new Error('the last move did not complete the hand');
            return r.hands[0];
        };
        const shown = rowOf(THIRD_BOARD_WINS);
        expect(shown).toMatchObject({variant: 'chicken', pots: [{amount: 60, eligible: [0, 1, 2], winners: [[0]], shares: [[60]]}]});
        expect(shown.boards).toHaveLength(3);
        expect(migrateSummary(shown)).toBe(shown);
        expect(migrateSummary(round(shown))).toEqual(shown);
        // History reads it like any other row: every shown hand, the pot as stored.
        const history = historyView(shown, null);
        expect(history.players.filter((p) => p.hole !== null)).toHaveLength(3);
        expect(history.pots).toEqual([{amount: 60, eligible: [0, 1, 2], winners: [[0]], shares: [[60]]}]);
        const folded = rowOf(FOLDED_ON_RIVER);
        expect(folded.pots).toEqual([{amount: 60, eligible: [0], winners: [[0]], shares: [[60]]}]);
        expect(migrateSummary(round(folded))).toEqual(folded);
    });
});
