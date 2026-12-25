// Reading a stored table state back: the room keeps it as a Mixed field, so this is the one place
// that checks its shape before the engine trusts it. A state of the current version comes back as it
// is (the same object) when every field has the right shape; one of an older version is checked
// against that version's own frozen shape and stepped forward, a version at a time, then checked as
// the current one; a state from a newer version — a deploy rolling back, or a document from the
// future — or of no version is refused (null), which the room store turns into a reload (newer) or a
// closed table rather than a crash. A stored field never changes meaning without bumping
// STATE_VERSION and adding a step here.
//
// Version 2 holds every field the modes, leaving after a hand, the host-approved buys and the asks
// need, and took every game it had, every board count and the 'discard' phase from the start, so the
// phases that dealt them needed no bump and a rollback closed no live table (lib/poker-night/config
// ENABLED gates only the input paths and the deal).
//
// Version 3 is version 2's fields, and is there for two things no version 2 deploy can read: the
// chicken id among the games a config or a hand may name, and a pot's parts — its `winners` and
// `shares`, a list a part — read by the kind of part the hand's game pays, where version 2 read every
// part as a board (docs/specs/2026-12-22-poker-night-chicken-and-drawmaha.md, "Versions"). For the
// three games version 2 had the parts are the boards, so no stored pot changes meaning and the step
// from 2 moves the number and nothing else. The number is what keeps a deploy that knows neither
// away from a state that may hold them: to it a 3 is newer, a reload, never a table to close.
//
// Every version below the live one is frozen: its schema is written out with lists and limits of
// its own — its games, streets and looks, its config's ranges and rules as numbers — and reads
// nothing from lib/poker-night/config, so a list that grows there, or a limit that moves, never
// changes what an old state may hold. A state labelled 2 that names the chicken id or holds a hand
// of five was never version 2's, and is refused. Only the live schema, version 3's, reads the live
// lists; the commit that next moves the version freezes it the same way.
//
// PokerHand rows (a HandSummary each) carry no version: migrateSummary reads one written before
// version 2 — a single board, flat pots — as today's, and every row since by the live lists.

import {z} from 'zod';
import {ASK_ANSWERS, ENTRY_KINDS, GameConfigSchema, RoomSettingsSchema, STATE_VERSION, STREETS, VARIANTS} from '@/lib/poker-night/config';
import type {HandSummary, TableState} from '@/lib/poker-night/types';

// ── what every version shares ──

// Shapes with no list or limit of the config's in them, the same since version 1. A version that
// changes one takes a copy of its own, and the versions before it keep this one.
const int = z.number().int();
const nat = int.min(0);
const card = int.min(0).max(51);
const cards5 = z.array(card).max(5);
const pid = z.string().min(1);
const whole = (min: number, max: number) => int.min(min).max(max);

const preAction = z.union([
    z.object({kind: z.enum(['check-fold', 'check', 'call-any']), atBet: nat}),
    z.object({kind: z.literal('call'), amount: nat, atBet: nat}),
]);

const seatFields = {
    pid, stack: nat, sittingOut: z.boolean(), sitOutNext: z.boolean(), away: z.boolean(), timeouts: nat,
    owesPost: z.boolean(), leaving: z.boolean(), removed: z.boolean(), pendingBuy: nat,
};

const ledgerRow = z.object({
    pid, bought: nat, cashedOut: nat, buys: nat, events: z.array(z.tuple([int, nat, nat])),
    hands: nat, wins: nat, biggestWin: nat, allIns: nat, peakChips: nat,
});

const handSeatFields = {
    seat: nat, pid, startStack: nat, committed: nat, streetBet: nat, actedAtBet: nat.nullable(),
    folded: z.boolean(), allIn: z.boolean(), shown: z.boolean(), pre: preAction.nullable(),
};

const resultFields = {
    completedAt: nat, showdown: z.boolean(), refund: z.object({seat: nat, amount: nat}).nullable(),
    showOrder: z.array(nat), nets: z.array(z.object({seat: nat, net: int})), revealMs: nat,
};

// A hand's fields but its street, which each version reads from its own list.
const handFields = {
    no: nat, startedAt: nat, button: nat, smallBlindSeat: nat, bigBlindSeat: nat, smallBlind: nat, bigBlind: nat, ante: nat,
    currentBet: nat, increment: nat, lastAggressor: nat.nullable(),
    actor: nat.nullable(), deadline: nat.nullable(), nextStreetAt: nat.nullable(),
    // A log line's time is relative to the hand's start, and a request received just before the deal
    // but processed after it lands a little below zero.
    log: z.array(z.tuple([int, nat, nat, nat, nat, nat, int])), logDropped: nat,
};

// A table's fields but its settings and its config, which each version reads by its own lists.
const stateFields = {
    status: z.enum(['open', 'playing', 'paused', 'closed']), closing: z.boolean(), configV: nat, hostPid: pid,
    lastBigBlind: nat.nullable(), button: nat.nullable(), handNo: nat, turn: nat, nextHandAt: nat.nullable(), createdAt: nat,
};

// A hand's boards from version 2 on: one five-card run a board, and the same number of cards out of
// every run — none, the flop, the turn or the river. (No board at all is refused here too: zod runs
// a refinement even after a list has failed its own length.)
const BOARD_LENGTHS: readonly number[] = [0, 3, 4, 5];
const boardsAgree = (h: {deck: readonly unknown[]; boards: readonly (readonly unknown[])[]}): boolean =>
    h.boards.length === h.deck.length && h.boards.every((b) => b.length === h.boards[0].length) && BOARD_LENGTHS.includes(h.boards[0]?.length ?? -1);

// A pot's parts from version 2 on: as many lists of shares as of winners, and a share a winner.
const partsAgree = (p: {winners: readonly (readonly unknown[])[]; shares: readonly (readonly unknown[])[]}): boolean =>
    p.winners.length === p.shares.length && p.winners.every((w, k) => w.length === p.shares[k].length);

// ── versions 1 and 2, frozen: what live tables held before version 3 ──

// What a version 2 state could say, written out here and read from nowhere else: its streets, its
// three games with the cards each deals and the most boards each ran, its looks. Version 1 had the
// same streets and looks, no game (a hand was Texas hold'em's two cards on one board) and a third
// rebuy policy.
const STREETS_V2 = ['preflop', 'flop', 'turn', 'river'] as const;
const GAMES_V2 = ['holdem', 'plo', 'triple-t'] as const;
const HOLE_CARDS_V2 = {holdem: 2, plo: 4, 'triple-t': 3} as const;
const MOST_BOARDS_V2 = {holdem: 1, plo: 3, 'triple-t': 1} as const;
const SCENES_V2 = ['casino-classic', 'midnight-lounge', 'neon-city', 'beach-sunset', 'deep-space', 'log-cabin', 'garden-party', 'my-theme'] as const;
const FELTS_V2 = ['emerald', 'royal-blue', 'burgundy', 'charcoal', 'violet', 'teal', 'tangerine', 'rose'] as const;
// An ask's answer is an index into the five version 2 had: waiting, shown, everyone, no, expired.
const LAST_ANSWER_V2 = 4;

// The room's settings are frozen with the rest, though no version has changed them: the scenes, the
// felts and the forty characters of a name are lists and a limit of the config's like any other. Read
// live, a frozen shape would move with them — a scene renamed or dropped later would make it refuse,
// and so close for good, every stored table wearing the old one, with no step having had the chance
// to read it. Written out, an old look stays readable for as long as its version does, and a change
// to one is a step below, where the compiler (a step is typed from the frozen shape to the next) and
// the fixtures meet it.
const settingsV2 = z.strictObject({
    name: z.string().max(40), scene: z.enum(SCENES_V2), felt: z.enum(FELTS_V2), throwables: z.boolean(), locked: z.boolean(), showToFriends: z.boolean(),
});

// A config's numbers as versions 1 and 2 bounded them, and the rules between them: the big blind no
// smaller than the small one, an ante of at most a big blind, and a buy-in between one big blind and
// the smaller of five hundred big blinds and ten million.
const configFieldsV2 = {
    seats: whole(2, 9), smallBlind: whole(1, 100_000), bigBlind: whole(1, 100_000), ante: whole(0, 100_000),
    buyInMin: whole(1, 10_000_000), buyInMax: whole(1, 10_000_000), maxRebuys: whole(1, 20).nullable(),
    turnSeconds: whole(15, 120), pauseSeconds: whole(3, 15), sitOutAfter: whole(1, 5),
};
const chipRulesV2 = (c: {smallBlind: number; bigBlind: number; ante: number; buyInMin: number; buyInMax: number}): boolean =>
    c.bigBlind >= c.smallBlind && c.ante <= c.bigBlind && c.buyInMin >= c.bigBlind && c.buyInMax >= c.buyInMin && c.buyInMax <= Math.min(500 * c.bigBlind, 10_000_000);

// Version 1: no game in the config, and a third rebuy policy, 'auto'; two cards a player, one run and
// one board; flat pots, and each shown hand kept with its value and the five cards that play.
const configV1 = z.strictObject({...configFieldsV2, rebuys: z.enum(['off', 'auto', 'approve'])}).refine(chipRulesV2);
const holeV1 = z.tuple([card, card]);
const settledPotV1 = z.object({amount: nat, eligible: z.array(nat), winners: z.array(nat), shares: z.array(nat)});
const shownHandV1 = z.object({seat: nat, cards: holeV1, value: nat.nullable(), best: cards5});
const handV1 = z.object({
    ...handFields, street: z.enum(STREETS_V2),
    seats: z.array(z.object({...handSeatFields, hole: holeV1})).min(2), deck: cards5, board: cards5,
    phase: z.enum(['betting', 'runout', 'complete']),
    result: z.object({...resultFields, pots: z.array(settledPotV1), hands: z.array(shownHandV1)}).nullable(),
});
const TableStateV1 = z.object({
    ...stateFields, v: z.literal(1), settings: settingsV2, config: configV1, requests: z.array(z.object({pid, amount: nat, at: nat})),
    seats: z.array(z.object(seatFields).nullable()), ledger: z.array(ledgerRow), hand: handV1.nullable(),
}).refine((s) => s.seats.length === s.config.seats);

// Version 2: one of its three games in the config, on one to three boards — more than one in PLO
// alone, and never more cards than a deck, by the cards its games dealt; a hand held and shown of two
// to four cards; one to three runs and boards; a pot paid in one to three parts; the throw-away.
const configV2 = z.strictObject({
    ...configFieldsV2, rebuys: z.enum(['off', 'approve']), variant: z.enum(GAMES_V2), boards: z.union([z.literal(1), z.literal(2), z.literal(3)]),
}).refine(chipRulesV2).refine((c) => c.boards <= MOST_BOARDS_V2[c.variant] && HOLE_CARDS_V2[c.variant] * c.seats + 5 * c.boards <= 52);
const holeV2 = z.array(card).min(2).max(4);
const settledPotV2 = z.object({amount: nat, eligible: z.array(nat), winners: z.array(z.array(nat).min(1)).min(1).max(3), shares: z.array(z.array(nat)).min(1).max(3)})
    .refine(partsAgree);
const shownHandV2 = z.object({seat: nat, cards: holeV2});
const handV2 = z.object({
    ...handFields, street: z.enum(STREETS_V2),
    variant: z.enum(GAMES_V2),
    seats: z.array(z.object({...handSeatFields, hole: holeV2})).min(2),
    deck: z.array(z.array(card).length(5)).min(1).max(3),
    boards: z.array(cards5).min(1).max(3),
    discards: z.array(z.tuple([nat, card])),
    phase: z.enum(['discard', 'betting', 'runout', 'complete']),
    result: z.object({...resultFields, pots: z.array(settledPotV2), hands: z.array(shownHandV2)}).nullable(),
    asks: z.array(z.tuple([nat, nat, int, nat.max(LAST_ANSWER_V2)])),
}).refine(boardsAgree);
const TableStateV2 = z.object({
    ...stateFields, v: z.literal(2), settings: settingsV2, config: configV2, requests: z.array(z.strictObject({pid, amount: nat, at: nat})),
    seats: z.array(z.object({...seatFields, leaveAfter: z.boolean()}).nullable()), ledger: z.array(ledgerRow), hand: handV2.nullable(),
    noAsks: z.array(pid), askCooldowns: z.array(z.tuple([pid, pid, nat])),
}).refine((s) => s.seats.length === s.config.seats);

type StateV1 = z.infer<typeof TableStateV1>;
type HandV1 = z.infer<typeof handV1>;
type StateV2 = z.infer<typeof TableStateV2>;
type HandV2 = z.infer<typeof handV2>;

// ── version 3, the live one ──

// Version 2's shape once more, and the only copy that reads the lists as they are today
// (lib/poker-night/config): the games — the chicken id with them, which joined the list in the commit
// that moved the version, so no deploy that reads a 3 lacks it — the streets, the answers to an ask,
// the looks, and the config's own schema and rules. Its bounds are still version 2's: a hand of two
// to four cards, one to three boards, a pot in one to three parts.
const settledPot = z.object({amount: nat, eligible: z.array(nat), winners: z.array(z.array(nat).min(1)).min(1).max(3), shares: z.array(z.array(nat)).min(1).max(3)})
    .refine(partsAgree);
const shownHand = z.object({seat: nat, cards: z.array(card).min(2).max(4)});
const hand = z.object({
    ...handFields, street: z.enum(STREETS),
    variant: z.enum(VARIANTS),
    seats: z.array(z.object({...handSeatFields, hole: z.array(card).min(2).max(4)})).min(2),
    deck: z.array(z.array(card).length(5)).min(1).max(3),
    boards: z.array(cards5).min(1).max(3),
    discards: z.array(z.tuple([nat, card])),
    phase: z.enum(['discard', 'betting', 'runout', 'complete']),
    result: z.object({...resultFields, pots: z.array(settledPot), hands: z.array(shownHand)}).nullable(),
    asks: z.array(z.tuple([nat, nat, int, nat.max(ASK_ANSWERS.length - 1)])),
}).refine(boardsAgree);

const TableStateV3 = z.object({
    ...stateFields, v: z.literal(3), settings: RoomSettingsSchema, config: GameConfigSchema, requests: z.array(z.strictObject({pid, amount: nat, at: nat})),
    seats: z.array(z.object({...seatFields, leaveAfter: z.boolean()}).nullable()), ledger: z.array(ledgerRow), hand: hand.nullable(),
    noAsks: z.array(pid), askCooldowns: z.array(z.tuple([pid, pid, nat])),
}).refine((s) => s.seats.length === s.config.seats);

// ── the steps ──

// Each is typed from the frozen shape it reads to the shape of the version after, so a field one
// version holds that the next does not take as it is fails to compile here.

const handV1ToV2 = (h: HandV1): HandV2 => ({
    no: h.no, startedAt: h.startedAt, variant: 'holdem', button: h.button, smallBlindSeat: h.smallBlindSeat, bigBlindSeat: h.bigBlindSeat,
    smallBlind: h.smallBlind, bigBlind: h.bigBlind, ante: h.ante,
    seats: h.seats.map((p) => ({...p, hole: [...p.hole]})),
    deck: [[...h.deck]], boards: [[...h.board]], discards: [], street: h.street, phase: h.phase, currentBet: h.currentBet, increment: h.increment,
    lastAggressor: h.lastAggressor, actor: h.actor, deadline: h.deadline, nextStreetAt: h.nextStreetAt, log: h.log, logDropped: h.logDropped,
    result: h.result && {
        ...h.result,
        pots: h.result.pots.map((p) => ({amount: p.amount, eligible: p.eligible, winners: [p.winners], shares: [p.shares]})),
        hands: h.result.hands.map((x) => ({seat: x.seat, cards: [...x.cards]})),
    },
    asks: [],
});

// Version 1 to 2. The config gains its game (Texas hold'em, one board), last, as DEFAULT_CONFIG has
// it; its rebuy policy 'auto' — rebuys at once — becomes 'approve', which now means every buy but
// the host's waits for the host once the first hand is dealt. Each seat gains leaveAfter (off); each
// ledger event's time goes from milliseconds to whole seconds; a request keeps its time (engine.buy
// holds a request REQUESTS.CHANGE_MS before it may change); the hand gains its game, its one
// board as a run and a board, no throw-aways and no asks, and its result pays each pot on that one
// board, its shown hands as their cards alone. The table has no asks turned off and no cooldowns.
// What comes out is version 2's frozen shape, for the next step to take on.
export const v1ToV2 = (s: StateV1): StateV2 => {
    const config = s.config;
    return {
        ...s,
        v: 2,
        config: {...config, rebuys: config.rebuys === 'auto' ? 'approve' : config.rebuys, variant: 'holdem', boards: 1},
        seats: s.seats.map((seat) => (seat ? {...seat, leaveAfter: false} : null)),
        requests: s.requests.map((r) => ({pid: r.pid, amount: r.amount, at: r.at})),
        ledger: s.ledger.map((row) => ({...row, events: row.events.map(([at, kind, amount]): [number, number, number] => [Math.floor(at / 1000), kind, amount])})),
        hand: s.hand ? handV1ToV2(s.hand) : null,
        noAsks: [],
        askCooldowns: [],
    };
};

// Version 2 to 3: the number, and nothing else. Every field of a version 2 state is one version 3
// reads the same way, so the state is copied key for key, in the order stored, under the new number
// (a config's key order is part of the engine's sameJson check).
export const v2ToV3 = (s: StateV2): TableState => ({...s, v: 3});

// A 3 is checked and handed back as it is. A 2 is checked against version 2's frozen shape, a 1
// against version 1's and stepped to 2; either is then stepped to 3 and checked as one. That last
// check is no frozen shape's over again, and stays through every later version: version 1's shape
// takes a run short of five cards, a board of one or two and a pot nobody won, a step carries each
// over as it is, and only the live shape refuses what comes out. Anything else — a newer version,
// no version, not a state — is null.
export const migrateState = (raw: unknown): TableState | null => {
    if (typeof raw !== 'object' || raw === null) return null;
    const v = (raw as {v?: unknown}).v;
    if (v === STATE_VERSION) return TableStateV3.safeParse(raw).success ? (raw as TableState) : null;
    let two: StateV2;
    if (v === 2) {
        if (!TableStateV2.safeParse(raw).success) return null;
        two = raw as StateV2;
    } else if (v === 1) {
        if (!TableStateV1.safeParse(raw).success) return null;
        two = v1ToV2(raw as StateV1);
    } else {
        return null;
    }
    const next = v2ToV3(two);
    return TableStateV3.safeParse(next).success ? next : null;
};

// Whether one version's own shape takes a value, with no step and no other version's check. The
// tests hold each frozen shape to its lists through it: migrateState's verdict on an old state is
// also the live shape's, once stepped, and while the two shapes are alike that second check would
// hide a frozen one grown too wide. Nothing reads a state through it.
const SHAPES = {1: TableStateV1, 2: TableStateV2, 3: TableStateV3} as const;
export const fitsVersion = (version: keyof typeof SHAPES, raw: unknown): boolean => SHAPES[version].safeParse(raw).success;

// The stored shapes themselves, by name: for the tests alone, as fitsVersion is.
// lib/poker-night/__tests__/stored-shapes.test.ts prints each one whole and holds it to a file
// written once, so a key, a list, a tuple or a bound that moves, either way, shows there whether or
// not a fixture happens to hold that field at its edge. A print does not show a rule written as a
// function (boardsAgree, partsAgree, a count of seats) or a field that takes another type and
// converts it (z.coerce prints as the plain field): the same file holds those by bending the
// baselines. (Asked for, not a list: the history's shapes are declared below.) Nothing reads a
// state or a row through it.
export const storedShapes = () => ({TableStateV1, TableStateV2, TableStateV3, SummaryV1, Summary, entry});

// ── history ──

// A PokerHand row carries no version, so its shape is today's, read by the live lists and widened in
// place when a game needs more of it: a row of a game added since reads back from the commit its id
// lands. The shape before version 2 — one board, flat pots — is told apart by having no `boards`.
const entry = z.object({
    seat: int, street: z.enum(STREETS), kind: z.enum(ENTRY_KINDS), amount: nat, to: nat, allIn: z.boolean(), timeout: z.boolean(), auto: z.boolean(), at: int,
});
const summaryFields = {
    no: nat, startedAt: nat, completedAt: nat, button: nat, smallBlind: nat, bigBlind: nat, ante: nat,
    log: z.array(entry), truncated: z.boolean(),
};
const summaryPlayer = {seat: nat, pid, startStack: nat, net: int, shown: z.boolean()};
const SummaryV1 = z.object({
    ...summaryFields, board: cards5,
    players: z.array(z.object({...summaryPlayer, hole: holeV1})),
    pots: z.array(settledPotV1), hands: z.array(shownHandV1),
});
const Summary = z.object({
    ...summaryFields, variant: z.enum(VARIANTS), boards: z.array(cards5).min(1).max(3),
    players: z.array(z.object({...summaryPlayer, hole: z.array(card).min(2).max(4), discard: card.nullable(), seenBy: z.array(pid)})),
    pots: z.array(settledPot), hands: z.array(shownHand),
});

// A PokerHand row's summary as today's HandSummary: as it is when written from version 2 on (it has
// `boards`), stepped forward when written before (one board, flat pots, shown hands with their
// value), null when it is neither.
export const migrateSummary = (raw: unknown): HandSummary | null => {
    if (typeof raw !== 'object' || raw === null) return null;
    if (Array.isArray((raw as {boards?: unknown}).boards)) return Summary.safeParse(raw).success ? (raw as HandSummary) : null;
    const old = SummaryV1.safeParse(raw);
    if (!old.success) return null;
    const s = raw as z.infer<typeof SummaryV1>;
    return {
        no: s.no, startedAt: s.startedAt, completedAt: s.completedAt, variant: 'holdem', button: s.button,
        smallBlind: s.smallBlind, bigBlind: s.bigBlind, ante: s.ante, boards: [[...s.board]],
        players: s.players.map((p) => ({seat: p.seat, pid: p.pid, startStack: p.startStack, net: p.net, hole: [...p.hole], shown: p.shown, discard: null, seenBy: []})),
        log: s.log, truncated: s.truncated,
        pots: s.pots.map((p) => ({amount: p.amount, eligible: [...p.eligible], winners: [[...p.winners]], shares: [[...p.shares]]})),
        hands: s.hands.map((h) => ({seat: h.seat, cards: [...h.cards]})),
    };
};
