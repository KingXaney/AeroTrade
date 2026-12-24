// The version 2 baselines state version 3 migrates from
// (docs/specs/2026-12-22-poker-night-chicken-and-drawmaha.md, lib/poker-night/migrate): what the
// engine wrote at state version 2, kept as JSON beside version 1's. The state version has moved (3),
// so every table open across that deploy has its version 2 state read through a frozen copy of
// version 2's shape, and a state that shape refuses is closed for good — so the shape is held here to
// what live tables really hold, not to what a new engine would write. Three files:
//
// - state-v2-showdown.json: a PLO table on three boards in its results pause after a showdown —
//   three pots, an uncalled bet handed back, each pot paid board by board to different players, and
//   a folded player who showed in the pause;
// - summary-v2.json: six hands as PokerHand history keeps them (a HandSummary each) — that
//   showdown's; a Triple T hand's, antes in, with every card thrown away; a hand whose winner showed
//   their cards to the one player who asked (seenBy), a newcomer's posted blind in it; a Triple T
//   hand won in its throw-away, three cards kept; and two PLO hands on three boards won without a
//   showdown, one folded before the flop and one on the river, each a pot of one part beside three
//   boards with no hand shown (a row keeps no flag for a showdown) — between them a line of every
//   kind history holds;
// - state-v2-corpus.json: ninety-six states, one per line with the kind it is an example of. From
//   seeded nights of Texas hold'em, PLO and Triple T: every kind version 1's corpus holds, in every
//   game. From scripted play: what version 2 added that a seeded night does not reach, or reaches
//   too rarely to rely on — PLO on two boards and on three, live and paid (boards won by different
//   players, an odd chip between boards and between tied winners, a side pot with fewer chips than
//   boards, an all-in run-out); nine seats on three boards, the 51-card deal; Triple T's throw-away
//   just opened, partly done, over (the clock throwing for the slow) and with leavers in it, a hand
//   played to its showdown and one won in the throw-away; an ask to see a hand in each answer it can
//   hold, a cooldown, asks turned off; a seat leaving after the hand, seats sitting out from the
//   next, requests waiting for the host with their times, a pre-action of each kind; a log line
//   timed before its deal; a game the host changed mid-hand; and a hand on two boards and on three
//   won without a showdown (folded before the flop, on the flop and on the river), where the engine
//   writes one pot of one part beside the boards' two or three runs: the stored pot the spec's
//   reading of a pot's parts (its section 2) takes as the whole pot and no board's. Beside those: a
//   config at the top of every range it has, and one at the bottom; and three things a table holds
//   seldom or briefly — started with its first hand still to come, a log past the two hundred lines
//   a hand keeps, a three-board hand called off, with no pot at all.
//
// The scripted tables wear eight looks in turn (a closed one keeps the lobby's). They start from the
// shared helper's table (fixtures.table: the seats, a ledger row each, the status, the last big blind
// and the next deal's time written in place, as version 1's showdown was) and every step from there
// is the engine's; three are opened as the nights' tables are, by createTable and the reducer alone
// — the two at a config's edges and the one started and not yet dealt. Between them the ninety-six
// say everything version 2's lists can — every game, rebuy policy, scene, felt, switch of a table's
// settings, status, phase, street, kind of log and ledger line, answer and early choice — and both
// ends of each range the test counts (unheld: the boards, the cards out, held and shown, the first
// card and the last, the players in a hand, a name's length, a pot's parts beside its boards). No
// more is claimed than is counted there. Known to be missing: the history row of a hand whose log
// overflowed (`truncated`, two hundred lines of it) — that hand is kept as a state alone.
//
// PN_WRITE_FIXTURES=1 npx vitest run lib/poker-night/__tests__/fixtures-v2.test.ts wrote them from
// the engine at state version 2 — seeded and stacked decks and scripted moves only, no clock and no
// Math.random, so a second run wrote the same bytes. The state version has moved on (3) and the
// writer, which refuses to run at any version but 2, is retired as version 1's was: it stays below as
// the record of how the files were made and what each was held to, and the files are never written
// again. This test reads them, holds every file to what it promises and steps each state to today's
// version: labelled 2, it passes version 2's frozen shape, and migrateState hands back the file with
// its number moved to 3 and nothing else touched (migrate.v2ToV3) — every field equal, key for key in
// the order stored. The state it hands back reads again as the same object and, through JSON, as an
// equal one; it keeps every invariant, is an example of the kind it is labelled, and plays on with
// every chip accounted for — its hand to the end, a throw-away included, and at every table still
// open the next hand dealt and played.
// "Playing on" is the clock's alone where the stored table deals by itself. Where it would not — a
// table not started or paused, fewer than two to deal in — playOn first does what its people would
// (the host starts or resumes it, players sit back in, the host says yes to a request waiting, a
// newcomer sits down), and the reader counts the tables that took each, so a table that goes on
// only once somebody acts is never read as one that deals on as stored. The lists and limits the
// test reads by are version 2's own, written out below, so it goes on meaning version 2 when the
// engine's grow.

import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {describe, expect, it, vi} from 'vitest';
import {ASK_EVERYONE, ASK_EXPIRED, ASK_NO, ASK_SHOWN, ASK_WAITING} from '@/lib/poker-night/asks';
import {legalFor, snapshotFromState} from '@/lib/poker-night/betting';
import {advance, nextDue} from '@/lib/poker-night/clock';
import {
    ASK_ANSWERS, ASKS, DEFAULT_CONFIG, ENTRY_KINDS, FELT_IDS, GameConfigSchema, HOLE_CARDS, KEEP, LEDGER_KINDS, REBUY_POLICIES, REQUESTS, SCENE_IDS,
    STATE_VERSION, STREETS, TABLE_LIMITS, VARIANTS,
} from '@/lib/poker-night/config';
import {FULL_DECK, shuffleWith, type DeckSource} from '@/lib/poker-night/deck';
import {createTable, forceClose, reduce} from '@/lib/poker-night/engine';
import {conservation, hasBought, ledgerRow} from '@/lib/poker-night/ledger';
import {migrateState, migrateSummary} from '@/lib/poker-night/migrate';
import {cleanTableName} from '@/lib/poker-night/names';
import {eligibleSeats, isLive, seatOf} from '@/lib/poker-night/seats';
import type {AskReply, GameConfig, HandSummary, Move, Reduced, RoomSettings, TableAction, TableState} from '@/lib/poker-night/types';
import {autoDiscard, handValue, nextModeOf, readShown} from '@/lib/poker-night/variants';
import {mulberry32} from '@/lib/random';
import {C, F, R, X, actBy, actorPid, cards, checkInvariants, deal, host, nowOf, ok, pidOf, play, randomNight, runOut, T0, table} from './fixtures';

const WRITE = process.env.PN_WRITE_FIXTURES === '1';
const file = (name: string): string => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const read = <T>(name: string): T => JSON.parse(readFileSync(file(name), 'utf8')) as T;

// ── version 2's own lists and limits ──

// What each list a stored state reads from could say when the files were written, as literals: the
// engine's lists grow (a game, a kind of log line) and this test goes on meaning version 2's. The
// writer held each to the engine's own.
const GAMES = ['holdem', 'plo', 'triple-t'] as const;
const SCENES = ['casino-classic', 'midnight-lounge', 'neon-city', 'beach-sunset', 'deep-space', 'log-cabin', 'garden-party', 'my-theme'] as const;
const FELTS = ['emerald', 'royal-blue', 'burgundy', 'charcoal', 'violet', 'teal', 'tangerine', 'rose'] as const;
const POLICIES = ['off', 'approve'] as const;
const STATUSES = ['open', 'playing', 'paused', 'closed'] as const;
const PHASES = ['discard', 'betting', 'runout', 'complete'] as const;
const STREET_NAMES = ['preflop', 'flop', 'turn', 'river'] as const;
const LINES = ['ante', 'small-blind', 'big-blind', 'post', 'fold', 'check', 'call', 'bet', 'raise', 'refund', 'show', 'void', 'discard'] as const;
const LEDGER_LINES = ['buy-in', 'rebuy', 'top-up', 'cash-out', 'removed'] as const;
const ANSWERS = ['waiting', 'shown', 'everyone', 'no', 'expired'] as const;
const EARLY_CHOICES = ['check-fold', 'check', 'call-any', 'call'] as const;

type Game = (typeof GAMES)[number];

// The top and the bottom of every range a config has, with the rules between its fields at their
// edge too (the blinds equal, the ante a whole big blind, a buy-in of one big blind): the writer
// held that the config check takes each and refuses a step past any of its numbers.
const TOP = {
    seats: 9, smallBlind: 100_000, bigBlind: 100_000, ante: 100_000, buyInMin: 10_000_000, buyInMax: 10_000_000, rebuys: 'approve', maxRebuys: 20,
    turnSeconds: 120, pauseSeconds: 15, sitOutAfter: 5, variant: 'plo', boards: 3,
} as const;
const BOTTOM = {
    seats: 2, smallBlind: 1, bigBlind: 1, ante: 0, buyInMin: 1, buyInMax: 1, rebuys: 'off', maxRebuys: 1,
    turnSeconds: 15, pauseSeconds: 3, sitOutAfter: 1, variant: 'holdem', boards: 1,
} as const;
// The longest name a table may have, the most big blinds a buy-in may be, and the lines a hand's log
// keeps (the latest: a longer hand counts the ones it dropped).
const NAME_MAX = 40;
const BUY_IN_BIG_BLINDS = 500;
const LOG_LINES = 200;

// ── scripted play ──

// Each move by whoever is on the clock, a moment's thought after their turn came.
const THINK_MS = 1500;
const paced = (state: TableState, ...list: Move[]): TableState =>
    list.reduce((s, move) => ok(reduce(s, actBy(s, actorPid(s), move, nowOf(s) + THINK_MS)), `move ${JSON.stringify(move)} by ${actorPid(s)}`), state);

// Decks shuffled from a seed: the same seed, the same cards.
const seededSource = (seed: number): DeckSource => {
    const random = mulberry32(seed);
    return {deck: () => shuffleWith(FULL_DECK, (max) => Math.floor(random() * max)), draw: () => 0};
};

// A step that must leave a history record: the state after it, and the record.
const recorded = (r: Reduced, what: string): {state: TableState; summary: HandSummary} => {
    const state = ok(r, what);
    if (!r.ok || r.hands.length === 0) throw new Error(`${what} made no summary`);
    return {state, summary: r.hands[r.hands.length - 1]};
};

// Paced moves the last of which ends the hand: the state after it, and the record it left.
const ended = (state: TableState, ...list: Move[]): {state: TableState; summary: HandSummary} => {
    const s = paced(state, ...list.slice(0, -1));
    return recorded(reduce(s, actBy(s, actorPid(s), list[list.length - 1], nowOf(s) + THINK_MS)), 'the last move');
};

// A table as the lobby makes it and its players fill it before the first deal: the host is p0, and
// every chip lands at once.
const opened = (config: Partial<GameConfig>, seats: readonly number[]): TableState => {
    let s = createTable({hostPid: pidOf(0), config: {...DEFAULT_CONFIG, ...config}, at: T0});
    seats.forEach((seat, k) => {
        s = ok(reduce(s, {type: 'sit', by: pidOf(seat), seat, buyIn: s.config.buyInMax, at: T0 + 1000 * (k + 1)}), 'sit');
    });
    return s;
};

// The most the player on the clock may raise to: the pot, in PLO.
const most = (s: TableState): Move => R(legalFor(snapshotFromState(s), s.hand!.actor!)!.raise!.max);

// ── the showdown ──

// Five players at a six-seat PLO table on three boards, its name, look and lock the host's own
// choices. p4 folds first, then everyone raises the pot until the chips are in: p3 all in for 1,500,
// p0 over the top for 5,000, p1 and p2 calling all in for 400 and 900 — so p0 gets 3,500 back
// uncalled and three pots are built. Each of the four holds a pocket pair, and the boards give out
// the sets: board 1 to the jacks (p1) and the nines (p3), board 2 to the tens (p2) and the nines,
// board 3 to nobody, where the queens (p0) are the best pair. So the main pot goes to p1, p2 and p0
// board by board (1,600 is 534, 533 and 533), the first side pot to p3, p2 and p0, the second to
// p3 twice and p0. Then the folded p4 shows in the pause.
const showdown = (): {state: TableState; summary: HandSummary} => {
    let s = table({0: 5000, 1: 400, 2: 900, 3: 1500, 4: 2000}, {config: {seats: 6, variant: 'plo', boards: 3}, lastBigBlind: 2});
    s = ok(host(s, {op: 'settings', patch: {name: "Ana's Friday table", scene: 'midnight-lounge', felt: 'royal-blue', throwables: false, locked: true, showToFriends: true}}), 'settings');
    s = deal(s, {holes: {0: 'QcQdAc4s', 1: 'JcJdKc3s', 2: 'TcTdAd4h', 3: '9c9dKd3h', 4: 'AhKh8c7c'}, boards: ['Jh9h5s2c6d', 'Th9s5d2s7d', '8h6s4d2h3c']});
    while (s.hand!.phase === 'betting') {
        const legal = legalFor(snapshotFromState(s), s.hand!.actor!)!;
        s = paced(s, actorPid(s) === pidOf(4) ? F : legal.raise ? R(legal.raise.max) : C);
    }
    s = runOut(s);
    return recorded(reduce(s, {type: 'show', by: pidOf(4), at: s.hand!.result!.completedAt + 500}), 'show');
};

// ── what a seeded night does not reach ──

type Entry = {kind: Kind; state: TableState};

// Three players at blinds of 10 and 20: seat 0 the small blind, 1 the big blind, 2 the button, who
// acts first before the flop; seat 0 first after it.
const three = (stacks: [number, number, number] = [1000, 1000, 1000], config: Partial<GameConfig> = {}): TableState =>
    table({0: stacks[0], 1: stacks[1], 2: stacks[2]}, {config, lastBigBlind: 0});

// Four at a six-seat table. With the last big blind at seat 0: seat 0 the small blind, 1 the big
// blind, 3 the button, and seat 2 first to act before the flop.
const four = (stacks: [number, number, number, number], config: Partial<GameConfig> = {}, lastBigBlind = 0): TableState =>
    table({0: stacks[0], 1: stacks[1], 2: stacks[2], 3: stacks[3]}, {config: {seats: 6, ...config}, lastBigBlind});

// The next hand dealt by the clock from a seeded shuffle.
const dealSeeded = (state: TableState, seed: number): TableState => {
    const r = advance(state, nowOf(state), seededSource(seed));
    if (r.steps !== 1 || !isLive(r.state.hand)) throw new Error('the clock dealt no hand');
    return r.state;
};

// The clock run to whatever falls due next, at the moment it does. Never a deal.
const NO_DECK: DeckSource = {
    deck: () => {
        throw new Error('no deal was due');
    },
    draw: () => 0,
};
const clockRun = (state: TableState): TableState => {
    const due = nextDue(state);
    if (!due) throw new Error('nothing is due');
    const r = advance(state, due.at, NO_DECK);
    if (r.steps !== 1) throw new Error(`the clock took ${r.steps} steps`);
    return r.state;
};

// A card thrown away `ms` into the throw-away.
const throwOf = (s: TableState, seat: number, card: string, ms: number): TableAction =>
    ({type: 'discard', by: pidOf(seat), turn: s.turn, card: cards(card)[0], at: s.hand!.startedAt + ms});

// A moment in the results pause, `ms` after the hand completed.
const inPause = (s: TableState, ms: number): number => s.hand!.result!.completedAt + ms;
const ask = (s: TableState, from: number, to: number, ms: number): TableAction => ({type: 'ask', by: pidOf(from), to: pidOf(to), at: inPause(s, ms)});
const reply = (s: TableState, from: number, to: number, show: AskReply, ms: number): TableAction =>
    ({type: 'reply', by: pidOf(from), to: pidOf(to), show, at: inPause(s, ms)});

// PLO on two boards and on three: live with the boards partly out, and paid board by board.
const ploStates = (): Entry[] => {
    const two = {variant: 'plo', boards: 2} as const;
    const all = {variant: 'plo', boards: 3} as const;
    // Seat 0 makes three aces on board 1 and three kings on board 2, against three nines on each.
    const SCOOP = {holes: {0: 'AsAhKsKh', 1: '2c2d7h8h', 2: '3c3s9c9d'}, boards: ['Ad7c8d9s2h', 'Kd6c3h4c9h']};
    // Seat 0 makes a royal flush on board 1; seat 1 four nines on board 2 and eights full on board
    // 3; seat 2 an ace-high flush on board 1 and nothing to match after it.
    const SPLIT = {holes: {0: 'JsTs4h5h', 1: '9c9d8h7h', 2: '6c6d2s3s'}, boards: ['AsKsQs2d3c', '9h9s4c4d5c', '8d8c7d7c2h']};

    // Two boards, on the turn: the button raised the pot and both blinds called; the big blind bet
    // the flop and was called twice, and bets again into a check. The small blind has "call" waiting
    // for the turn to come round; the button is on the clock.
    let live2 = deal(three([1500, 1500, 1500], two), {holes: {0: 'AsKsQdJd', 1: 'AhAd7c7d', 2: 'KhQhJcTc'}, boards: ['Ac7h2s9d4c', 'KdQc5h3s8s']});
    live2 = paced(live2, R(70), C, C, X, R(100), C, C, X, R(250));
    live2 = play(live2, {type: 'pre', by: pidOf(0), pre: {kind: 'call', amount: 250}, at: nowOf(live2) + 700});

    // Two boards, paid: the button raises, the small blind calls, the big blind folds; checked down,
    // the small blind takes both boards — 140 as 70 and 70.
    const paid2 = paced(deal(three([1000, 1000, 1000], two), SCOOP), R(60), C, F, X, X, X, X, X, X);

    // Three boards, on the flop: a call, a pot raise from the button, the small blind folds and two
    // call; on the flop the big blind checks, the next player bets, and the button is on the clock.
    const live3 = paced(dealSeeded(four([1500, 1500, 1500, 1500], all), 31), C, R(90), F, C, C, X, R(140));

    // Three boards, paid: limped round; the small blind bets the flop, the big blind calls, the
    // button folds; checked down, 140 is 47, 47 and 46 — board 1 to seat 0, boards 2 and 3 to seat 1.
    const paid3 = paced(deal(three([1000, 1000, 1000], all), SPLIT), C, C, X, R(40), C, F, X, X, X, X);

    // Three boards, each to a different player: queens, jacks and tens in the pocket, and each
    // board brings one of them its third. Limped and checked down: 60 as 20 a board.
    const apart = paced(
        deal(three([1000, 1000, 1000], all), {holes: {0: 'QcQd7s2h', 1: 'JcJd6s3h', 2: 'TcTd5s4h'}, boards: ['Qh9s4c2d8h', 'JhKs3c8d2c', 'ThAs6d9c3d']}),
        C, C, X, X, X, X, X, X, X, X, X, X,
    );

    // An odd chip between two boards: at blinds of 5 and 10 the small blind folds to a raise to 20
    // that two call, so the pot is 65 — 33 on board 1 (kings, a third on the board) and 32 on board 2
    // (queens, the same).
    const oddBoards = paced(
        deal(four([1000, 1000, 1000, 1000], {...two, smallBlind: 5, bigBlind: 10}), {
            holes: {0: 'As9h6c5d', 1: 'KcKd7s2h', 2: 'QcQd6s3h', 3: 'JcJd5s4h'}, boards: ['Kh9s4c2d8h', 'QhTs3c8d2c'],
        }),
        R(20), C, F, C, X, X, X, X, X, X, X, X, X,
    );

    // An odd chip between tied winners: 150 is 75 a board, and on board 1 seats 0 and 1 hold the same
    // queen-high straight — 38 to seat 0, the first of them left of the button, and 37 to seat 1.
    // Board 2 is seat 2's, on three aces.
    const oddTie = paced(
        deal(three([1000, 1000, 1000], two), {holes: {0: 'QsJs4d4c', 1: 'QdJd3h3c', 2: 'AhAc7d6d'}, boards: ['Th9c8s2d5h', 'AdKs3s7h2c']}),
        R(50), C, C, X, X, X, X, X, X, X, X, X,
    );

    // Fewer chips than boards: stacks of 100, 101 and 500 all in before the flop make a main pot of
    // 300 and a side pot of 2, which three boards share as 1, 1 and nothing. Kept twice: with the
    // flop of every board out and the hands face up, the run-out on its clock; and paid.
    const allIn = paced(deal(three([100, 101, 500], all), SPLIT), R(70), R(100), R(101), C);
    const running = ok(reduce(allIn, {type: 'deal-street', at: allIn.hand!.nextStreetAt!}), 'deal-street');
    const emptyPart = runOut(running);

    // Nine dealt in on three boards from a seeded shuffle, 51 of the 52 cards: everyone in for the
    // big blind, and three checks into the flop.
    let nine = table(Object.fromEntries(Array.from({length: 9}, (_, i) => [i, 2000])), {config: {seats: 9, ...all}, lastBigBlind: 8});
    nine = paced(dealSeeded(nine, 39), C, C, C, C, C, C, C, C, X, X, X, X);

    return [
        {kind: 'plo-2-live', state: live2}, {kind: 'plo-2-paid', state: paid2}, {kind: 'plo-3-live', state: live3}, {kind: 'plo-3-paid', state: paid3},
        {kind: 'boards-apart', state: apart}, {kind: 'odd-chip-boards', state: oddBoards}, {kind: 'odd-chip-tie', state: oddTie},
        {kind: 'empty-part', state: emptyPart}, {kind: 'boards-runout', state: running}, {kind: 'nine-on-three', state: nine},
    ];
};

// Triple T: its throw-away before, inside and after, a hand to its showdown and one that ends in the
// throw-away — with the record history keeps of each of those two.
const tripleTStates = (): {entries: Entry[]; summary: HandSummary; threeKept: HandSummary} => {
    const game = {variant: 'triple-t'} as const;

    // Just opened: three cards each, nobody has thrown — and the big blind is all in from posting
    // 15 of the 20, and throws a card away like everyone else.
    const open = deal(four([1000, 15, 1000, 1000], game), {holes: {0: 'AhKd7c', 1: 'QsQd2h', 2: '9c8c3s', 3: 'JhJs4d'}, board: '2c5d9hJcKc'});

    // Partly done, antes in: seats 0 and 3 have thrown, seats 2 and 1 still hold three.
    let partly = deal(four([1200, 800, 1500, 950], {...game, ante: 5}, 2), {holes: {2: '8h8d3c', 3: 'AcTs5d', 0: 'KsQs6h', 1: '7d7s7h'}, board: '4sJd9s2dAh'});
    partly = play(partly, throwOf(partly, 0, '6h', 2100), throwOf(partly, 3, '5d', 3400));

    // Over: of five, three throw; at the deadline the clock throws for the other two (the odd one
    // out of a pair, flagged as its own) and the betting opens on the player after the big blind.
    // Every card thrown is in the hand's discards.
    let over = deal(
        table({0: 1000, 1: 1000, 2: 1000, 3: 1000, 4: 1000}, {config: {seats: 6, ...game}, lastBigBlind: 3}),
        {holes: {3: 'AsAd9h', 4: 'KhQh2c', 0: 'TdTc4s', 1: '6s5s5h', 2: 'JcJd8s'}, board: '7c3dQsKc9d'},
    );
    over = clockRun(play(over, throwOf(over, 4, '2c', 1800), throwOf(over, 0, '4s', 2600), throwOf(over, 2, '8s', 4100)));

    // A hand to its showdown, antes in: three throw, the clock throws for the big blind; a raise
    // before the flop folds the big blind, a bet on the flop folds another, and a river bet is called
    // — a pair of kings against a pair of jacks, two cards shown each.
    let hand = deal(four([1000, 1000, 1000, 1000], {...game, ante: 5}), {holes: {0: 'AhKd7c', 1: 'QsQd2h', 2: '9c8c3s', 3: 'JhTh4d'}, board: '2c5d9hJsKc'});
    hand = clockRun(play(hand, throwOf(hand, 0, '7c', 1500), throwOf(hand, 2, '3s', 2200), throwOf(hand, 3, '4d', 2900)));
    hand = paced(hand, C, R(60), C, F, C, X, X, R(100), C, F, X, X, R(150));
    const complete = recorded(reduce(hand, actBy(hand, actorPid(hand), C, nowOf(hand) + THINK_MS)), 'the call');

    // Won in the throw-away: the button and the small blind leave owing chips, so they fold, and the
    // big blind wins still holding three — and shows all three in the pause.
    let won = deal(three([1000, 1000, 1000], game), {holes: {0: 'AhKd7c', 1: 'QsQd2h', 2: '9c8c3s'}});
    won = play(won, {type: 'leave', by: pidOf(2), at: won.hand!.startedAt + 1500}, {type: 'leave', by: pidOf(0), at: won.hand!.startedAt + 2500});
    const kept = recorded(reduce(won, {type: 'show', by: pidOf(1), at: inPause(won, 800)}), 'the show');

    // Leavers in the throw-away, then the betting: the button leaves owing the big blind and folds,
    // keeping three; the host removes the big blind, who owes nothing, so a card is thrown for them
    // and they stay in, away; the other two throw.
    let leavers = deal(four([1000, 1000, 1000, 1000], game), {holes: {0: 'KsQs6h', 1: 'AcTs5d', 2: '8h8d3c', 3: '7d7s2h'}, board: '4sJd9s2dAh'});
    leavers = play(leavers, {type: 'leave', by: pidOf(3), at: leavers.hand!.startedAt + 1200});
    leavers = ok(host(leavers, {op: 'kick', pid: pidOf(1)}, leavers.hand!.startedAt + 2000), 'kick');
    leavers = play(leavers, throwOf(leavers, 0, '6h', 2600), throwOf(leavers, 2, '3c', 3300));

    return {
        entries: [
            {kind: 'discard-open', state: open}, {kind: 'discard-partly', state: partly}, {kind: 'discard-done', state: over},
            {kind: 'triple-t-complete', state: complete.state}, {kind: 'throw-away-won', state: kept.state}, {kind: 'throw-away-leavers', state: leavers},
        ],
        summary: complete.summary,
        threeKept: kept.summary,
    };
};

// Asks to see a hand, in every answer one can hold, and the record history keeps of a hand shown to
// one player alone.
const askStates = (): {entries: Entry[]; summary: HandSummary} => {
    // A walk: the button and the small blind fold, and seat 1 takes the blinds with nothing shown.
    const walk = (from: TableState): TableState => paced(deal(from, {holes: {0: 'AhAd', 1: 'KhKd', 2: 'QhQd'}}), F, F);

    // Waiting: the button asks the winner, who has not answered.
    let waiting = walk(three());
    waiting = play(waiting, ask(waiting, 2, 1, 1200));

    // Shown to the one who asked, alone: nothing is turned up at the table. A fourth player sat down
    // before this hand, posts a big blind on the button and folds with the others.
    let one = play(three(), {type: 'sit', by: pidOf(3), seat: 3, buyIn: 2000, at: T0 + 1000});
    one = paced(deal(one, {holes: {0: 'AhAd', 1: 'KhKd', 2: 'QhQd', 3: 'JhJd'}}), F, F, F);
    one = play(one, ask(one, 2, 1, 900));
    const shown = recorded(reduce(one, reply(one, 1, 2, 'one', 2400)), 'the answer');

    // Shown to everyone: an ask answered with a show.
    let everyone = walk(three());
    everyone = play(everyone, ask(everyone, 0, 1, 600));
    everyone = play(everyone, reply(everyone, 1, 0, 'all', 1700));

    // Refused, twice over two hands: the first no's cooldown outlives its hand, the second's ask is
    // still in the hand it was about.
    let refused = walk(three());
    refused = play(refused, ask(refused, 2, 1, 700));
    refused = play(refused, reply(refused, 1, 2, 'none', 1900));
    refused = paced(deal(refused, {holes: {0: '9h8h', 1: '7c2d', 2: 'AsKs'}}), F, F);
    refused = play(refused, ask(refused, 0, 2, 800));
    refused = play(refused, reply(refused, 2, 0, 'none', 2000));

    // Run out: at a table its host paused mid-hand no deal ends the asks, so the first, unanswered
    // for its fifteen seconds, is written down as run out — with its cooldown — when the same player
    // asks someone else, whose ask waits.
    let expired = deal(three(), {holes: {0: 'AhAd', 1: 'KhKd', 2: 'QhQd'}});
    expired = paced(ok(host(expired, {op: 'pause'}, nowOf(expired) + 800), 'pause'), F, F);
    expired = play(expired, ask(expired, 2, 1, 1000));
    expired = play(expired, ask(expired, 2, 0, 1000 + ASKS.WAIT_MS + 500));

    return {
        entries: [
            {kind: 'ask-waiting', state: waiting}, {kind: 'ask-shown', state: shown.state}, {kind: 'ask-everyone', state: everyone},
            {kind: 'ask-refused', state: refused}, {kind: 'ask-expired', state: expired},
        ],
        summary: shown.summary,
    };
};

// What only its own player sees, a request with its time, and the rest: each mid-hand at a Texas
// hold'em table dealt from a seeded shuffle.
const seatStates = (): Entry[] => {
    // Two players turned "Let others ask to see my cards" off; on the flop, antes in.
    let noAsks = dealSeeded(four([2000, 1400, 2600, 900], {ante: 5}), 21);
    noAsks = play(noAsks, {type: 'allow-asks', by: pidOf(1), on: false, at: nowOf(noAsks) + 400}, {type: 'allow-asks', by: pidOf(3), on: false, at: nowOf(noAsks) + 1000});
    noAsks = paced(noAsks, C, C, C, X);

    // On the flop, seat 3 chose to leave after this hand: still in it, not away.
    let leaveAfter = paced(dealSeeded(four([1800, 2000, 2400, 1600], {}, 1), 22), C, C, C, X);
    leaveAfter = play(leaveAfter, {type: 'leave-after', by: pidOf(3), on: true, at: nowOf(leaveAfter) + 900});

    // On the flop, two seats sit out from the next deal: seat 2 asked to, the host sat seat 3 out.
    let sitOutNext = paced(dealSeeded(four([2000, 2000, 2000, 2000], {}, 2), 23), C, C, C, X);
    sitOutNext = play(sitOutNext, {type: 'sit-out', by: pidOf(2), at: nowOf(sitOutNext) + 700});
    sitOutNext = ok(host(sitOutNext, {op: 'sit-out', pid: pidOf(3)}, nowOf(sitOutNext) + 1600), 'sit-out');

    // Two requests wait for the host, each with its time: a newcomer who sat down during the hand —
    // no chips, no ledger row — and a top-up its player changed once the wait allowed, so it is the
    // newer of the two.
    let requests = dealSeeded(table({0: 2000, 1: 1200, 2: 2000}, {config: {seats: 6, buyInMin: 500}, lastBigBlind: 0}), 24);
    const asked = nowOf(requests);
    requests = play(
        requests,
        {type: 'sit', by: pidOf(4), seat: 4, buyIn: 2000, at: asked + 2000},
        {type: 'buy', by: pidOf(1), amount: 800, at: asked + 4000},
        {type: 'buy', by: pidOf(1), amount: 500, at: asked + 4000 + REQUESTS.CHANGE_MS},
    );

    // The first player to act is on the clock, and the other four have each set a different early
    // choice: call 20, call any, check or fold, check.
    let pre = dealSeeded(table({0: 2000, 1: 2000, 2: 2000, 3: 2000, 4: 2000}, {config: {seats: 6}, lastBigBlind: 1}), 25);
    const dealt = nowOf(pre);
    pre = play(
        pre,
        {type: 'pre', by: pidOf(4), pre: {kind: 'call', amount: 20}, at: dealt + 600},
        {type: 'pre', by: pidOf(0), pre: {kind: 'call-any'}, at: dealt + 900},
        {type: 'pre', by: pidOf(1), pre: {kind: 'check-fold'}, at: dealt + 1300},
        {type: 'pre', by: pidOf(2), pre: {kind: 'check'}, at: dealt + 1700},
    );

    // The small blind's leave reached the server a moment before the deal and was applied after it
    // (mutation.planMutation runs a step at the time its request arrived): they fold out of turn, and
    // the fold's line is timed before the hand's start.
    let early = dealSeeded(four([2000, 2000, 2000, 2000], {}, 1), 26);
    early = play(early, {type: 'leave', by: pidOf(1), at: early.hand!.startedAt - 240});

    // On the flop of a Texas hold'em hand, the host picked PLO on three boards: the config is the
    // next hand's, the hand in play keeps its own game.
    let changing = paced(dealSeeded(table({0: 2000, 1: 2000, 2: 2000}, {config: {seats: 6}, lastBigBlind: 0}), 27), C, C, X);
    changing = ok(host(changing, {op: 'config', patch: {variant: 'plo', boards: 3}}, nowOf(changing) + 1100), 'config');

    return [
        {kind: 'no-asks', state: noAsks}, {kind: 'leave-after', state: leaveAfter}, {kind: 'sit-out-next', state: sitOutNext},
        {kind: 'request-waiting', state: requests}, {kind: 'pre-each-kind', state: pre}, {kind: 'log-before-deal', state: early},
        {kind: 'game-changing', state: changing},
    ];
};

// The top and the bottom of every range a config has, each at a table opened and filled as the lobby
// and its players would.
const limitStates = (): Entry[] => {
    // The top: nine at PLO on three boards, blinds and an ante of 100,000 each and ten million a
    // stack. Before the flop — three boards with nothing out — a call, a raise of the pot and a fold.
    let top = opened(TOP, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
    top = paced(dealSeeded(ok(host(top, {op: 'start'}, T0 + 12_000), 'start'), 41), C);
    top = paced(top, most(top), F);

    // The bottom: two with a chip each at blinds of 1 and 1, so both are all in from posting and the
    // cards are face up, the run-out on its clock. The board will play for both, a chip back each.
    let bottom = ok(host(opened(BOTTOM, [0, 1]), {op: 'start'}, T0 + 5000), 'start');
    bottom = deal(bottom, {holes: {0: '2c3d', 1: '4h5s'}, board: 'AsKsQsJsTs'});

    return [{kind: 'config-highest', state: top}, {kind: 'config-lowest', state: bottom}];
};

// PLO on two boards and on three, won without a showdown: everyone else folds, so there is one pot
// and it is one part — the whole of it — beside the boards' two or three runs, with no hand shown.
// With the record history keeps of the two on three boards.
const foldedStates = (): {entries: Entry[]; preflop: HandSummary; river: HandSummary} => {
    const two = {variant: 'plo', boards: 2} as const;
    const all = {variant: 'plo', boards: 3} as const;
    const RUNS = ['Ad7h2c9s4c', 'Kd6c3hTc5s', 'Qh8s5d2h4d'];

    // Three boards, folded before the flop: the button raises the pot, to 70, on aces and kings, and
    // both blinds fold. No card of any board is out. The 50 nobody called comes back, and the blinds
    // with the 20 that matched the big blind are the pot: 50.
    const preflop = ended(deal(three([1000, 1000, 1000], all), {holes: {0: 'JdTd9c8c', 1: '7c2d6h3s', 2: 'AsAhKsKh'}, boards: RUNS}), R(70), F, F);

    // Two boards, folded on the flop: the button raises to 60, the small blind calls and the big
    // blind folds; with three cards out on each board the small blind checks and folds to a bet of
    // 100, which comes back. The pot is 140.
    const flop = paced(
        deal(three([1000, 1000, 1000], two), {holes: {0: 'QsJs9d8d', 1: '7c2d6h3s', 2: 'AsAhKsKh'}, boards: RUNS.slice(0, 2)}),
        R(60), C, F, X, R(100), F,
    );

    // Three boards, folded on the river: limped round; the small blind bets 40 on the flop, the big
    // blind calls and the button folds; the turn is checked, and with every board full the big blind
    // folds to a bet of 100, which comes back. Fifteen board cards out, as after a showdown, and the
    // pot of 140 still one part.
    const river = ended(
        deal(three([1000, 1000, 1000], all), {holes: {0: 'AsAhKsKh', 1: 'JdTd9c8c', 2: '7c2d6h3s'}, boards: RUNS}),
        C, C, X, R(40), C, F, X, X, R(100), F,
    );

    return {
        entries: [{kind: 'plo-3-folded-preflop', state: preflop.state}, {kind: 'plo-2-folded-flop', state: flop}, {kind: 'plo-3-folded-river', state: river.state}],
        preflop: preflop.summary,
        river: river.summary,
    };
};

// What a table holds seldom or only for a moment, none of it a shape of its own: a table started
// whose first cards are still to come, a log past the lines it keeps, and three boards with no pot.
const rareStates = (): Entry[] => {
    // Three sat down and the host pressed Deal: the table is playing, with no hand yet and the first
    // deal three seconds off.
    const started = ok(host(opened({}, [0, 1, 2]), {op: 'start'}, T0 + 6000), 'start');

    // Heads-up, 250 big blinds each, and each raises the least they may until the chips are in: after
    // the blinds, 249 raises and a call — 252 lines, of which the log keeps the latest two hundred
    // and counts 52 dropped. Both hold ace-king and the board helps neither: the pot is split.
    const raiseOf = (s: TableState) => legalFor(snapshotFromState(s), s.hand!.actor!)!.raise;
    let war = deal(table({0: 5000, 1: 5000}, {config: {seats: 2, buyInMin: 20, buyInMax: 10_000}, lastBigBlind: 0}), {holes: {0: 'AsKd', 1: 'AhKc'}, board: 'Qs7d9hJc4s'});
    for (let raise = raiseOf(war); raise; raise = raiseOf(war)) war = paced(war, R(raise.min));
    war = runOut(paced(war, C));

    // A three-board hand called off on the turn: limped and checked that far when the room is closed
    // by force, as an idle one is. Every chip goes back and everyone is cashed out; beside the three
    // boards there is no pot at all.
    const turn = paced(dealSeeded(three([1000, 1000, 1000], {variant: 'plo', boards: 3}), 33), C, C, X, X, X, X, X);
    const calledOff = forceClose(turn, nowOf(turn) + 1000);

    return [{kind: 'started-undealt', state: started}, {kind: 'log-overflowed', state: war}, {kind: 'boards-called-off', state: calledOff}];
};

// ── the kinds ──

// Version 1's kinds, which a seeded night reaches in every game (but a table not yet started and a
// hand called off, built beside the nights as version 1's were).
const V1_KINDS = [
    'open', 'preflop-pre', 'flop', 'turn', 'river', 'runout', 'complete-showdown', 'complete-uncontested', 'leaving', 'removed', 'pending-buy',
    'requests', 'closing', 'paused', 'sitting-out', 'away', 'owes-post', 'busted', 'voided', 'closed',
] as const;

// What the nights are not searched for, each from scripted play: what version 2 added, the top and
// the bottom of what a config may say, a hand on two or three boards that ended with no showdown, and
// three things a table holds seldom or briefly.
const V2_KINDS = [
    'plo-2-live', 'plo-2-paid', 'plo-3-live', 'plo-3-paid', 'boards-apart', 'odd-chip-boards', 'odd-chip-tie', 'empty-part', 'boards-runout',
    'nine-on-three', 'discard-open', 'discard-partly', 'discard-done', 'triple-t-complete', 'throw-away-won', 'throw-away-leavers',
    'ask-waiting', 'ask-shown', 'ask-everyone', 'ask-refused', 'ask-expired', 'no-asks', 'leave-after', 'sit-out-next', 'request-waiting',
    'pre-each-kind', 'log-before-deal', 'game-changing', 'config-highest', 'config-lowest',
    'plo-3-folded-preflop', 'plo-2-folded-flop', 'plo-3-folded-river', 'started-undealt', 'log-overflowed', 'boards-called-off',
] as const;

type Kind = (typeof V1_KINDS)[number] | (typeof V2_KINDS)[number];

const KINDS: readonly Kind[] = [...V1_KINDS, ...V2_KINDS];

// Every kind a state is an example of (a state can be several).
const kindsOf = (s: TableState): Kind[] => {
    const out: Kind[] = [];
    const hand = s.hand;
    const live = isLive(hand);
    // Version 1's, as fixtures-v1.test.ts reads them — but 'busted' is a player who lost the chips
    // they bought, never a newcomer whose first chips still wait for the host.
    if (s.status === 'open') out.push('open');
    if (s.status === 'paused') out.push('paused');
    if (s.status === 'closed') out.push(hand?.log.some((e) => e[0] === -1) ? 'voided' : 'closed');
    if (s.closing) out.push('closing');
    if (live && hand.phase === 'betting') {
        if (hand.street === 'preflop' && hand.seats.some((p) => p.pre !== null)) out.push('preflop-pre');
        if (hand.street !== 'preflop') out.push(hand.street);
    }
    if (live && hand.phase === 'runout' && hand.nextStreetAt !== null) out.push('runout');
    if (hand?.phase === 'complete' && s.status !== 'closed') out.push(hand.result?.showdown ? 'complete-showdown' : 'complete-uncontested');
    for (const seat of s.seats) {
        if (!seat) continue;
        if (seat.leaving && seat.removed) out.push('removed');
        else if (seat.leaving) out.push('leaving');
        if (seat.pendingBuy > 0) out.push('pending-buy');
        if (seat.sittingOut && !seat.away) out.push('sitting-out');
        if (seat.away) out.push('away');
        if (seat.owesPost) out.push('owes-post');
        if (seat.stack === 0 && seat.pendingBuy === 0 && !live && hasBought(ledgerRow(s, seat.pid))) out.push('busted');
    }
    if (s.requests.length > 0) out.push('requests');
    // Version 2's.
    if (hand) {
        const boards = hand.deck.length;
        const out3 = hand.boards[0].length;
        const result = hand.result;
        const paid = hand.phase === 'complete' && result !== null && result.showdown;
        // PLO on two boards and on three: mid-hand with the boards partly out, and paid board by board.
        if (hand.variant === 'plo' && boards > 1) {
            if (live && out3 >= 3 && out3 < 5) out.push(boards === 2 ? 'plo-2-live' : 'plo-3-live');
            if (live && hand.phase === 'runout' && hand.nextStreetAt !== null && out3 >= 3) out.push('boards-runout');
            if (paid) {
                out.push(boards === 2 ? 'plo-2-paid' : 'plo-3-paid');
                // A pot two of whose boards have no winner in common.
                if (result.pots.some((pot) => pot.winners.some((a, j) => pot.winners.some((b, k) => k > j && !a.some((seat) => b.includes(seat)))))) out.push('boards-apart');
                // A pot that does not divide between its boards: the first boards hold a chip more.
                if (result.pots.some((pot) => pot.amount % boards !== 0)) out.push('odd-chip-boards');
                // A board's part shared by tied winners with a chip left over, which the first takes.
                if (result.pots.some((pot) => pot.shares.some((part) => part.length > 1 && part[0] !== part[part.length - 1]))) out.push('odd-chip-tie');
                // A pot with fewer chips than boards: a board's part with nothing in it.
                if (result.pots.some((pot) => pot.shares.some((part) => part.every((chips) => chips === 0)))) out.push('empty-part');
            }
            // Won without a showdown: everyone else folded, so the one pot is one part — the whole of
            // it, whatever the boards — and no hand is shown. Folded before the flop (no card out on
            // any board, the uncalled bet back), on the flop, and on the river with every board full.
            const unshown = hand.phase === 'complete' && result !== null && !result.showdown && result.hands.length === 0
                && result.pots.length === 1 && result.pots[0].winners.length === 1;
            if (unshown && boards === 3 && out3 === 0 && result.refund !== null) out.push('plo-3-folded-preflop');
            if (unshown && boards === 2 && out3 === 3) out.push('plo-2-folded-flop');
            if (unshown && boards === 3 && out3 === 5) out.push('plo-3-folded-river');
            // Called off: no pot at all beside the boards.
            if (s.status === 'closed' && result !== null && result.pots.length === 0 && hand.log.some((e) => e[0] === -1)) out.push('boards-called-off');
        }
        // Nine dealt in on three boards: 36 hole cards and three runs of five, 51 of the 52.
        if (hand.seats.length === 9 && boards === 3 && hand.seats.every((p) => p.hole.length === 4)) out.push('nine-on-three');
        // Triple T's throw-away: just opened, partly done, over with every thrown card kept, and with
        // a leaver who folded in it still holding three; a hand at its showdown, and one won in the
        // throw-away whose winner showed all three.
        if (hand.variant === 'triple-t') {
            if (live && hand.phase === 'discard') out.push(hand.discards.length === 0 ? 'discard-open' : 'discard-partly');
            if (live && hand.phase === 'betting') {
                if (hand.seats.every((p) => p.hole.length === 2 && hand.discards.some(([seat]) => seat === p.seat))) out.push('discard-done');
                if (hand.seats.some((p) => p.folded && p.hole.length === 3)) out.push('throw-away-leavers');
            }
            if (paid && hand.discards.length > 0 && s.status !== 'closed') out.push('triple-t-complete');
            if (hand.phase === 'complete' && result !== null && !result.showdown && result.hands.some((h) => h.cards.length === 3)) out.push('throw-away-won');
        }
        // An ask to see a hand, by how it stands: waiting, shown to the one who asked, shown to
        // everyone, refused (its cooldown kept) or run out.
        const answers = new Set(hand.asks.map((e) => e[3]));
        if (answers.has(ASK_WAITING)) out.push('ask-waiting');
        if (answers.has(ASK_SHOWN)) out.push('ask-shown');
        if (answers.has(ASK_EVERYONE)) out.push('ask-everyone');
        if (answers.has(ASK_NO) && s.askCooldowns.length > 0) out.push('ask-refused');
        if (answers.has(ASK_EXPIRED)) out.push('ask-expired');
        // A pre-action of each of the four kinds waiting at once.
        if (live && hand.phase === 'betting' && new Set(hand.seats.flatMap((p) => (p.pre ? [p.pre.kind] : []))).size === 4) out.push('pre-each-kind');
        // A log line timed before the hand's own start.
        if (hand.log.some((e) => e[6] < 0)) out.push('log-before-deal');
        // A log past the lines a hand keeps: the latest of them, and a count of those gone.
        if (hand.logDropped > 0 && hand.log.length === LOG_LINES) out.push('log-overflowed');
        // The hand in play is not the game the config deals next.
        const next = nextModeOf(s.config);
        if (live && (hand.variant !== next.variant || boards !== next.boards)) out.push('game-changing');
    }
    // Started by its host, its first deal timed and not yet dealt.
    if (s.status === 'playing' && hand === null && s.nextHandAt !== null) out.push('started-undealt');
    if (s.noAsks.length > 0) out.push('no-asks');
    if (live && s.seats.some((seat) => seat?.leaveAfter)) out.push('leave-after');
    if (live && s.seats.some((seat) => seat?.sitOutNext)) out.push('sit-out-next');
    // The config at the top of every range it has, or at the bottom.
    const says = (edge: Partial<GameConfig>): boolean => (Object.keys(edge) as (keyof GameConfig)[]).every((key) => s.config[key] === edge[key]);
    if (says(TOP)) out.push('config-highest');
    if (says(BOTTOM)) out.push('config-lowest');
    // A request with its time whose player sits with nothing and has no ledger row yet: first chips
    // waiting for the host.
    if (s.requests.some((r) => Number.isSafeInteger(r.at) && seatOf(s, r.pid) !== null && s.seats[seatOf(s, r.pid)!]!.stack === 0 && ledgerRow(s, r.pid) === null)) {
        out.push('request-waiting');
    }
    return [...new Set(out)];
};

// ── the corpus ──

const NIGHTS = 200;
// What a seeded night is searched for: every version 1 kind but the two built beside it.
const SEEDED: readonly Kind[] = V1_KINDS.filter((kind) => kind !== 'open' && kind !== 'voided');

// Who waits at each game's table before its first deal: the host alone, as the lobby makes a table,
// at the deepest buy-in its blinds allow (500 big blinds); four at a PLO table set to three boards;
// two at a Triple T table with an ante.
const OPEN: Record<Game, {config: Partial<GameConfig>; seats: readonly number[]}> = {
    holdem: {config: {buyInMin: 20, buyInMax: BUY_IN_BIG_BLINDS * 20}, seats: [0]},
    plo: {config: {boards: 3}, seats: [0, 2, 3, 5]},
    'triple-t': {config: {ante: 5}, seats: [0, 4]},
};

// One game's share. A table before its first deal: the nights start theirs at once. Then a state of
// every kind from seeded nights of that game: night n of game g plays seed 1000·g + n and is searched
// from its (2 + n mod 7)th hand on for the first state of a kind still missing, so every state is
// another table's, early in its night or well into it — until every kind is found. And a hand called
// off: the first night's last live state, closed by force as an idle room is.
const nights = (game: Game): Entry[] => {
    const g = GAMES.indexOf(game);
    const picked: Entry[] = [{kind: 'open', state: opened({variant: game, ...OPEN[game].config}, OPEN[game].seats)}];
    const has = (kind: Kind): boolean => picked.some((entry) => entry.kind === kind);
    for (let n = 1; n <= NIGHTS && SEEDED.some((kind) => !has(kind)); n++) {
        for (const {state} of randomNight(1000 * g + n, 400, game)) {
            if (state.handNo < 2 + (n % 7)) continue;
            const kind = kindsOf(state).find((k) => SEEDED.includes(k) && !has(k));
            if (kind === undefined) continue;
            picked.push({kind, state: structuredClone(state)});
            break;
        }
    }
    let lastLive: TableState | null = null;
    for (const {state} of randomNight(1000 * g + 1, 400, game)) if (isLive(state.hand)) lastLive = state;
    if (lastLive) picked.push({kind: 'voided', state: forceClose(lastLive, nowOf(lastLive) + 1000)});
    return picked;
};

// Eight looks, which the scripted tables wear in turn (the nights' tables keep the lobby's): every
// scene and every felt, each switch both ways, and names from none to the longest a table may have.
const NAMES = ['', 'Friday night', "Zoë's game", 'Table nine', "The long Thursday games at Ana and Ben's", 'PLO', 'Deep stacks, slow blinds', 'One more orbit'];
const LOOKS: RoomSettings[] = SCENES.map((scene, k) => ({
    name: NAMES[k], scene, felt: FELTS[(k + 3) % FELTS.length], throwables: k % 2 === 1, locked: k % 3 === 0, showToFriends: k % 4 === 1,
}));

// Each table with its look, as its host sets one from the drawer: nothing else about it moves. A
// closed table takes none — nothing reaches it — and keeps the lobby's, as the nights' tables do.
const worn = (entries: readonly Entry[]): Entry[] => entries.map(({kind, state}, k) => {
    if (state.status === 'closed') return {kind, state};
    const dressed = ok(host(state, {op: 'settings', patch: LOOKS[k % LOOKS.length]}), 'settings');
    if (JSON.stringify({...dressed, settings: state.settings}) !== JSON.stringify(state)) throw new Error(`${kind}: its look moved more than its look`);
    return {kind, state: dressed};
});

type Baselines = {showdown: TableState; summaries: HandSummary[]; corpus: Entry[]};

// Everything the three files hold: the showdown; its record, the Triple T hand's, the hand shown to
// one player alone, the Triple T hand won with three cards kept and the two three-board hands won
// without a showdown; and the corpus, each game's nights and then the scripted states.
const baselines = (): Baselines => {
    const paid = showdown();
    const tripleT = tripleTStates();
    const asks = askStates();
    const folded = foldedStates();
    return {
        showdown: paid.state,
        summaries: [paid.summary, tripleT.summary, asks.summary, tripleT.threeKept, folded.preflop, folded.river],
        corpus: [
            ...GAMES.flatMap((game) => nights(game)),
            ...worn([...ploStates(), ...tripleT.entries, ...asks.entries, ...seatStates(), ...limitStates(), ...folded.entries, ...rareStates()]),
        ],
    };
};

// Every value version 2's lists can say, each switch of a table's settings both ways and both ends
// of the ranges counted here (boards, cards, players in a hand, a name's length, a pot's parts beside
// its boards) — each named when no state holds it. What it does not count, the baselines do not claim.
const unheld = (states: readonly TableState[]): string[] => {
    const hands = states.flatMap((s) => (s.hand ? [s.hand] : []));
    const missing: string[] = [];
    const want = <T>(what: string, values: readonly T[], held: readonly T[]): void => {
        for (const value of values) if (!held.includes(value)) missing.push(`${what}: ${String(value)}`);
    };
    const indexes = (list: readonly unknown[]): number[] => list.map((_, k) => k);
    want('status', STATUSES, states.map((s) => s.status));
    want('game', GAMES, states.map((s) => s.config.variant));
    want("a hand's game", GAMES, hands.map((h) => h.variant));
    want('rebuys', POLICIES, states.map((s) => s.config.rebuys));
    want('no limit on rebuys', [true], states.map((s) => s.config.maxRebuys === null));
    want('a buy-in of 500 big blinds', [true], states.map((s) => s.config.buyInMax === BUY_IN_BIG_BLINDS * s.config.bigBlind));
    want('scene', SCENES, states.map((s) => s.settings.scene));
    want('felt', FELTS, states.map((s) => s.settings.felt));
    for (const key of ['throwables', 'locked', 'showToFriends'] as const) want(key, [true, false], states.map((s) => s.settings[key]));
    want("a name's length", [0, NAME_MAX], states.map((s) => s.settings.name.length));
    want('phase', PHASES, hands.map((h) => h.phase));
    want('street', STREET_NAMES, hands.map((h) => h.street));
    want('boards', [1, 2, 3], hands.map((h) => h.deck.length));
    want('cards out on a board', [0, 3, 4, 5], hands.map((h) => h.boards[0].length));
    want('cards held', [2, 3, 4], hands.flatMap((h) => h.seats.map((p) => p.hole.length)));
    want('cards shown', [2, 3, 4], hands.flatMap((h) => h.result?.hands.map((shown) => shown.cards.length) ?? []));
    want('card', [0, 51], hands.flatMap((h) => [...h.deck.flat(), ...h.seats.flatMap((p) => p.hole)]));
    want('players in a hand', [2, 9], hands.map((h) => h.seats.length));
    want('log line', indexes(LINES), hands.flatMap((h) => h.log.map((e) => e[1])));
    want("a log line's street", indexes(STREET_NAMES), hands.flatMap((h) => h.log.map((e) => e[5])));
    want('ledger line', indexes(LEDGER_LINES), states.flatMap((s) => s.ledger.flatMap((row) => row.events.map((e) => e[1]))));
    want('answer to an ask', indexes(ANSWERS), hands.flatMap((h) => h.asks.map((e) => e[3])));
    want('early choice', EARLY_CHOICES, hands.flatMap((h) => h.seats.flatMap((p) => (p.pre ? [p.pre.kind] : []))));
    // A paid pot's parts beside its hand's boards: a part a board after a showdown; one part alone,
    // whatever the boards, when everyone else folded.
    want("a pot's parts and its hand's boards", ['1 of 1', '1 of 2', '1 of 3', '2 of 2', '3 of 3'], hands.flatMap((h) => h.result?.pots.map((pot) => `${pot.winners.length} of ${h.deck.length}`) ?? []));
    return missing;
};

// The writer's promise: nothing it builds reads the clock or draws from Math.random.
const sealed = <T>(build: () => T): T => {
    const random = vi.spyOn(Math, 'random').mockImplementation(() => {
        throw new Error('the writer drew from Math.random');
    });
    const now = vi.spyOn(Date, 'now').mockImplementation(() => {
        throw new Error('the writer read the clock');
    });
    try {
        return build();
    } finally {
        random.mockRestore();
        now.mockRestore();
    }
};

const pretty = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

// One state per line, so the file diffs line by line.
const corpusJson = (list: readonly Entry[]): string => `{"states": [\n${list.map((entry) => JSON.stringify(entry)).join(',\n')}\n]}\n`;

const filesOf = (b: Baselines): Record<string, string> => ({
    'state-v2-showdown.json': pretty(b.showdown),
    'summary-v2.json': pretty(b.summaries),
    'state-v2-corpus.json': corpusJson(b.corpus),
});

// ── reading them back ──

// A stored state as the room reads it today. The file holds version 2: migrateState checks it against
// version 2's frozen shape and steps it, and hands back the file with its number moved and nothing
// else touched — every field equal, key for key in the order stored — a version 3 state, which read
// again is the very object. The step writes nothing into what it was handed.
const stored = (raw: Record<string, unknown>, what: string): TableState => {
    expect(raw.v, what).toBe(2);
    const before = JSON.stringify(raw);
    const s = migrateState(raw);
    expect(s, what).not.toBeNull();
    expect(s, what).not.toBe(raw);
    expect(s, what).toStrictEqual({...raw, v: 3});
    expect(JSON.stringify(s), what).toBe(JSON.stringify({...raw, v: 3}));
    expect(JSON.stringify(raw), what).toBe(before);
    expect(migrateState(s), what).toBe(s);
    return s!;
};

// A failure with the state it came from.
const named = <T>(what: string, body: () => T): T => {
    try {
        return body();
    } catch (e) {
        throw new Error(`${what}: ${e instanceof Error ? e.message : String(e)}`);
    }
};

// A live hand played to its end — a card thrown away by everyone still to (the one the clock would
// throw), checks and calls, the run-out on its clock — then the next hand dealt from a seeded deck
// and played the same way. Whatever it takes to deal one happens first, a minute on: the host starts
// a table not yet started and resumes a paused one; and where fewer than two would be dealt in,
// everyone holding chips who sat out or went away comes back, the host says yes to each request
// waiting that the table's rules still allow, and newcomers take free seats with the table's buy-in
// (the host's yes theirs too, once a first hand has been dealt). So only a closed table is handed
// back with no next hand played. Every state on the way keeps its invariants. With the state comes
// what it took beyond the clock, each kind of help once: none means the table dealt on exactly as it
// was stored; any means only that it deals on once somebody acts.
const NEWCOMERS = [pidOf(90), pidOf(91)];
const HELP = ['start', 'resume', 'sit-in', 'approve', 'newcomer'] as const;
type Help = (typeof HELP)[number];
const playOn = (start: TableState, seed: number): {state: TableState; help: Help[]} => {
    const source = seededSource(seed);
    const given = new Set<Help>();
    const help = (): Help[] => HELP.filter((kind) => given.has(kind));
    const finish = (from: TableState): TableState => {
        let s = from;
        for (let guard = 0; guard < 400 && isLive(s.hand); guard++) {
            const hand = s.hand;
            if (hand.phase === 'discard') {
                const p = hand.seats.find((q) => !q.folded && q.hole.length === HOLE_CARDS['triple-t']);
                if (!p) throw new Error('a throw-away with nobody still to throw');
                s = ok(reduce(s, {type: 'discard', by: p.pid, turn: s.turn, card: autoDiscard(p.hole), at: nowOf(s)}), 'discard');
            } else if (hand.phase === 'betting') {
                const legal = legalFor(snapshotFromState(s), hand.actor!)!;
                s = ok(reduce(s, actBy(s, actorPid(s), legal.check ? X : C, nowOf(s))), 'move');
            } else {
                s = ok(reduce(s, {type: 'deal-street', at: hand.nextStreetAt!}), 'deal-street');
            }
            checkInvariants(s);
        }
        if (isLive(s.hand)) throw new Error('the hand did not end');
        return s;
    };
    let s = finish(start);
    // What the table does next comes a minute on.
    const later = nowOf(s) + 60_000;
    if (s.status === 'open' || s.status === 'paused') {
        const op = s.status === 'open' ? 'start' : 'resume';
        s = ok(host(s, {op}, later), 'the host');
        given.add(op);
        checkInvariants(s);
    }
    const short = (t: TableState): boolean => t.status === 'playing' && !t.closing && eligibleSeats(t).length < 2;
    if (short(s)) {
        const back = s.seats.flatMap((seat) => (seat && seat.stack > 0 && !seat.leaving && (seat.sittingOut || seat.sitOutNext || seat.away) ? [seat.pid] : []));
        for (const pid of back) {
            s = ok(reduce(s, {type: 'sit-in', by: pid, at: later + 1000}), 'sit-in');
            given.add('sit-in');
        }
        checkInvariants(s);
    }
    if (short(s)) {
        for (const {pid, amount} of s.requests) {
            // A request the rules have stopped since it was made (rebuys turned off) keeps waiting.
            const yes = host(s, {op: 'approve', pid, amount}, later + 2000);
            if (!yes.ok) continue;
            s = yes.state;
            given.add('approve');
        }
        checkInvariants(s);
    }
    for (const pid of NEWCOMERS) {
        const free = s.seats.indexOf(null);
        if (!short(s) || free < 0) break;
        s = ok(reduce(s, {type: 'sit', by: pid, seat: free, buyIn: s.config.buyInMax, at: later + 3000}), 'sit');
        const waiting = s.requests.find((r) => r.pid === pid);
        if (waiting) s = ok(host(s, {op: 'approve', pid, amount: waiting.amount}, later + 4000), 'approve');
        given.add('newcomer');
        checkInvariants(s);
    }
    if (s.status === 'closed') return {state: s, help: help()};
    if (s.status !== 'playing' || s.closing || s.nextHandAt === null || eligibleSeats(s).length < 2) throw new Error('an open table deals no next hand');
    s = advance(s, s.nextHandAt, source).state;
    if (!isLive(s.hand)) throw new Error('no hand was dealt');
    checkInvariants(s);
    return {state: finish(s), help: help()};
};

describe('the version 2 baselines', () => {
    it.runIf(WRITE)('are written from the engine at state version 2, the same bytes every time', () => {
        expect(STATE_VERSION).toBe(2);
        // The literal lists and limits above are the engine's own today.
        expect([VARIANTS, SCENE_IDS, FELT_IDS, REBUY_POLICIES, STREETS, ENTRY_KINDS, LEDGER_KINDS, ASK_ANSWERS]).toEqual([GAMES, SCENES, FELTS, POLICIES, STREET_NAMES, LINES, LEDGER_LINES, ANSWERS]);
        expect([TABLE_LIMITS.tableName, TABLE_LIMITS.buyIn.bigBlinds, KEEP.LOG_SUMMARY]).toEqual([NAME_MAX, BUY_IN_BIG_BLINDS, LOG_LINES]);
        for (const [edge, step] of [[TOP, 1], [BOTTOM, -1]] as const) {
            expect(GameConfigSchema.safeParse(edge).success).toBe(true);
            for (const [key, value] of Object.entries(edge)) {
                if (typeof value === 'number') expect(GameConfigSchema.safeParse({...edge, [key]: value + step}).success, `${key} ${value + step}`).toBe(false);
            }
        }
        const built = sealed(baselines);
        // Each table's name is one the room keeps as typed.
        for (const name of [...NAMES, built.showdown.settings.name]) expect(cleanTableName(name) ?? '', name).toBe(name);
        // Every state is one the room reads back as it is, keeps its invariants, loses nothing in
        // JSON and is an example of its label; every kind is there, version 1's in every game.
        for (const state of [built.showdown, ...built.corpus.map((entry) => entry.state)]) {
            expect(migrateState(state)).toBe(state);
            checkInvariants(state);
            expect(JSON.parse(JSON.stringify(state))).toStrictEqual(state);
        }
        for (const {kind, state} of built.corpus) expect(kindsOf(state), kind).toContain(kind);
        expect(KINDS.filter((kind) => !built.corpus.some((entry) => entry.kind === kind))).toEqual([]);
        for (const game of GAMES) {
            const its = built.corpus.filter((entry) => entry.state.config.variant === game);
            expect(V1_KINDS.filter((kind) => !its.some((entry) => entry.kind === kind)), game).toEqual([]);
        }
        expect(unheld(built.corpus.map((entry) => entry.state))).toEqual([]);
        for (const summary of built.summaries) {
            expect(migrateSummary(summary)).toBe(summary);
            expect(JSON.parse(JSON.stringify(summary))).toStrictEqual(summary);
        }
        // Built again, it is the same bytes.
        const files = filesOf(built);
        expect(filesOf(sealed(baselines))).toEqual(files);
        for (const [name, text] of Object.entries(files)) writeFileSync(file(name), text);
    }, 120_000);

    it('keep a showdown on three boards: three pots, an uncalled bet handed back, each pot paid board by board, and a folded hand shown in the pause', () => {
        const s = stored(read<Record<string, unknown>>('state-v2-showdown.json'), 'the showdown');
        checkInvariants(s);
        const hand = s.hand!;
        const result = hand.result!;
        expect([hand.variant, hand.phase, result.showdown]).toEqual(['plo', 'complete', true]);
        expect(hand.boards.map((board) => board.length)).toEqual([5, 5, 5]);
        expect(hand.boards).toEqual(hand.deck);
        expect(result.refund).toEqual({seat: 0, amount: 3500});
        // The main pot does not divide by three: board 1 holds the odd chip.
        expect(result.pots.map((pot) => [pot.amount, pot.eligible, pot.winners, pot.shares])).toEqual([
            [1600, [2, 3, 0, 1], [[1], [2], [0]], [[534], [533], [533]]],
            [1500, [2, 3, 0], [[3], [2], [0]], [[500], [500], [500]]],
            [1200, [3, 0], [[3], [3], [0]], [[400], [400], [400]]],
        ]);
        // Each board's winners are its strongest eligible hands, read from the cards the state keeps.
        for (const pot of result.pots) {
            hand.boards.forEach((board, k) => {
                const value = (seat: number) => handValue(hand.variant, hand.seats.find((p) => p.seat === seat)!.hole, board);
                const top = Math.max(...pot.eligible.map(value));
                expect(pot.winners[k]).toEqual(pot.eligible.filter((seat) => value(seat) === top));
            });
        }
        expect(result.nets).toEqual([{seat: 2, net: 133}, {seat: 3, net: -200}, {seat: 4, net: 0}, {seat: 0, net: -67}, {seat: 1, net: 134}]);
        expect(s.seats.map((seat) => seat?.stack ?? null)).toEqual([4933, 534, 1033, 1300, 2000, null]);
        // Every live hand shown, four cards each, read on all three boards; the folded player's,
        // shown in the pause, is the last.
        expect(result.hands.map((h) => [h.seat, h.cards.length])).toEqual([[2, 4], [3, 4], [0, 4], [1, 4], [4, 4]]);
        for (const h of result.hands) expect(readShown(hand.variant, hand.boards, h).reads.map((r) => r.best.length)).toEqual([5, 5, 5]);
        expect(hand.seats.find((p) => p.seat === 4)).toMatchObject({folded: true, shown: true});
        expect(result.revealMs).toBe(7400);
        // The room's look and lock are the host's.
        expect(s.settings).toEqual({name: "Ana's Friday table", scene: 'midnight-lounge', felt: 'royal-blue', throwables: false, locked: true, showToFriends: true});
        expect(migrateState(JSON.parse(JSON.stringify(s)))).toEqual(s);
        // And the table deals on, as it is stored.
        const {state: on, help} = playOn(s, 1);
        expect(help).toEqual([]);
        expect(on.handNo).toBe(2);
        expect(conservation(on).ok).toBe(true);
    });

    it('keep six hands as history holds them: the showdown on three boards, a Triple T hand with its cards thrown away, a hand shown to one player alone, a Triple T hand won with three cards kept, and two three-board hands won without a showdown', () => {
        const rows = read<HandSummary[]>('summary-v2.json');
        expect(rows).toHaveLength(6);
        // Read back through migrateSummary, each is the very object: today's shape already.
        for (const row of rows) expect(migrateSummary(row)).toBe(row);
        // Between them they hold a line of every kind but a hand called off, which history never keeps.
        expect(LINES.filter((kind) => !rows.some((row) => row.log.some((e) => e.kind === kind)))).toEqual(['void']);
        // None has lost a line of its log: the hand whose log overflowed is kept as a state alone (the
        // corpus's 'log-overflowed'), its row — two hundred lines, `truncated` — left out for its size.
        expect(rows.map((row) => row.truncated)).toEqual([false, false, false, false, false, false]);
        // Each row's boards, then the parts of each of its pots: a part a board where the hand was
        // shown down, one part alone where it was not, however many boards it had.
        expect(rows.map((row) => [row.boards.length, ...row.pots.map((pot) => pot.winners.length)])).toEqual([[3, 3, 3, 3], [1, 1], [1, 1], [1, 1], [3, 1], [3, 1]]);
        const [paid, tripleT, asked, kept, folded, river] = rows;

        // The showdown's: the hand the showdown state holds, with every hole card dealt.
        const hand = read<TableState>('state-v2-showdown.json').hand!;
        expect([paid.no, paid.variant, paid.startedAt, paid.completedAt]).toEqual([hand.no, 'plo', hand.startedAt, hand.result!.completedAt]);
        expect(paid.boards).toEqual(hand.boards);
        expect(paid.boards.map((board) => board.length)).toEqual([5, 5, 5]);
        expect(paid.players.map((p) => [p.seat, p.hole.length, p.shown, p.discard, p.seenBy])).toEqual(
            [[2, 4, true, null, []], [3, 4, true, null, []], [4, 4, true, null, []], [0, 4, true, null, []], [1, 4, true, null, []]],
        );
        expect(paid.players.map((p) => p.net)).toEqual([133, -200, 0, -67, 134]);
        expect(paid.pots).toEqual(hand.result!.pots);
        expect(paid.pots.map((pot) => [pot.winners, pot.shares])).toEqual([
            [[[1], [2], [0]], [[534], [533], [533]]],
            [[[3], [2], [0]], [[500], [500], [500]]],
            [[[3], [3], [0]], [[400], [400], [400]]],
        ]);
        expect(paid.hands).toEqual(hand.result!.hands);
        expect(paid.hands.map((h) => h.seat)).toEqual([2, 3, 0, 1, 4]);
        // The uncalled bet went back before the boards ran out; the folded player's show is its last line.
        expect(paid.log.filter((e) => e.kind === 'refund').map((e) => [e.seat, e.amount])).toEqual([[0, 3500]]);
        expect(paid.log.at(-1)).toMatchObject({seat: 4, kind: 'show'});

        // The Triple T hand's: antes in, one board, two cards kept each and the card each threw away
        // — three of them by their players, the big blind's by the clock — in lines that name no card.
        expect([tripleT.variant, tripleT.ante, tripleT.boards.map((board) => board.length)]).toEqual(['triple-t', 5, [5]]);
        expect(tripleT.players.map((p) => [p.seat, p.hole.length, p.shown, p.net])).toEqual([[0, 2, true, 405], [1, 2, false, -25], [2, 2, false, -65], [3, 2, true, -315]]);
        for (const p of tripleT.players) {
            expect(p.discard).not.toBeNull();
            expect(p.hole).not.toContain(p.discard);
        }
        expect(tripleT.log.filter((e) => e.kind === 'ante').map((e) => [e.seat, e.amount])).toEqual([[0, 5], [1, 5], [2, 5], [3, 5]]);
        const throws = tripleT.log.filter((e) => e.kind === 'discard');
        expect(throws.map((e) => [e.seat, e.amount, e.timeout])).toEqual([[0, 0, false], [2, 0, false], [3, 0, false], [1, 0, true]]);
        expect(tripleT.pots.map((pot) => [pot.amount, pot.winners, pot.shares])).toEqual([[720, [[0]], [[720]]]]);
        expect(tripleT.hands.map((h) => [h.seat, h.cards.length])).toEqual([[0, 2], [3, 2]]);

        // The hand shown to one player alone: everyone folded to the big blind — a newcomer's posted
        // big blind with the rest — who answered one player's ask with their cards, so history says
        // who saw them and nothing was turned up at the table.
        expect([asked.variant, asked.boards]).toEqual(['holdem', [[]]]);
        expect(asked.players.map((p) => [p.pid, p.net, p.shown, p.seenBy])).toEqual([['p0', -10, false, []], ['p1', 30, false, ['p2']], ['p2', 0, false, []], ['p3', -20, false, []]]);
        expect(asked.log.filter((e) => e.kind === 'post').map((e) => [e.seat, e.amount])).toEqual([[3, 20]]);
        expect(asked.hands).toEqual([]);
        expect(asked.log.some((e) => e.kind === 'show')).toBe(false);

        // The Triple T hand won in its throw-away: nobody threw a card, so all three dealt are each
        // player's still and none is named thrown; the winner showed all three.
        expect([kept.variant, kept.boards]).toEqual(['triple-t', [[]]]);
        expect(kept.players.map((p) => [p.pid, p.net, p.hole.length, p.discard, p.shown])).toEqual([['p0', -10, 3, null, false], ['p1', 10, 3, null, true], ['p2', 0, 3, null, false]]);
        expect(kept.hands.map((h) => [h.seat, h.cards.length])).toEqual([[1, 3]]);
        expect(kept.log.some((e) => e.kind === 'discard')).toBe(false);
        expect(kept.log.at(-1)).toMatchObject({seat: 1, kind: 'show'});

        // The two three-board hands won without a showdown are the hands the corpus keeps under their
        // kinds. A row has no word for "no showdown": it is the one part, and no hand shown.
        const {states} = read<{states: {kind: Kind; state: TableState}[]}>('state-v2-corpus.json');
        for (const [row, kind] of [[folded, 'plo-3-folded-preflop'], [river, 'plo-3-folded-river']] as const) {
            const its = states.find((entry) => entry.kind === kind)!.state.hand!;
            expect([row.no, row.variant, row.startedAt, row.completedAt], kind).toEqual([its.no, 'plo', its.startedAt, its.result!.completedAt]);
            expect(row.boards, kind).toEqual(its.boards);
            expect(row.pots, kind).toEqual(its.result!.pots);
            expect(row.players.map((p) => [p.hole, p.shown, p.discard, p.seenBy]), kind).toEqual(its.seats.map((p) => [p.hole, false, null, []]));
            expect(row.players.every((p) => p.hole.length === 4), kind).toBe(true);
            expect(row.hands, kind).toEqual([]);
        }
        // Folded before the flop: no card of any board out, the button's raise of the pot folding both
        // blinds, and what nobody called handed back — the last line.
        expect(folded.boards).toEqual([[], [], []]);
        expect(folded.log.map((e) => [e.seat, e.kind, e.amount])).toEqual([[0, 'small-blind', 10], [1, 'big-blind', 20], [2, 'raise', 70], [0, 'fold', 0], [1, 'fold', 0], [2, 'refund', 50]]);
        expect(folded.pots).toEqual([{amount: 50, eligible: [2], winners: [[2]], shares: [[50]]}]);
        expect(folded.players.map((p) => [p.pid, p.net])).toEqual([['p0', -10], ['p1', -20], ['p2', 30]]);
        // Folded on the river: every board full, as after a showdown — and still one part, to the
        // player whose river bet nobody called.
        expect(river.boards.map((board) => board.length)).toEqual([5, 5, 5]);
        expect(river.pots).toEqual([{amount: 140, eligible: [0], winners: [[0]], shares: [[140]]}]);
        expect(river.players.map((p) => [p.pid, p.net])).toEqual([['p0', 80], ['p1', -60], ['p2', -20]]);
        expect(river.log.at(-1)).toMatchObject({seat: 0, kind: 'refund', amount: 100});
    });

    it('keep a corpus of every kind of state a stored room can hold, each one valid, an example of its label and played on', () => {
        const {states} = read<{states: {kind: Kind; state: Record<string, unknown>}[]}>('state-v2-corpus.json');
        // One state of every version 1 kind in each game, and one of every kind scripted play adds.
        expect(states).toHaveLength(GAMES.length * V1_KINDS.length + V2_KINDS.length);
        expect(KINDS.filter((kind) => !states.some((entry) => entry.kind === kind))).toEqual([]);
        for (const game of GAMES) {
            const its = states.filter((entry) => (entry.state.config as GameConfig).variant === game);
            expect(V1_KINDS.filter((kind) => !its.some((entry) => entry.kind === kind)), game).toEqual([]);
        }
        const closedAt: Kind[] = [];
        const held: TableState[] = [];
        // How many dealt their next hand exactly as stored, how many only with help, and how many
        // needed each kind of it.
        let asStored = 0;
        let withHelp = 0;
        const helped: Record<Help, number> = {start: 0, resume: 0, 'sit-in': 0, approve: 0, newcomer: 0};
        states.forEach(({kind, state: raw}, i) => {
            const what = `state ${i} (${kind})`;
            expect(KINDS, what).toContain(kind);
            const s = stored(raw, what);
            held.push(s);
            named(what, () => checkInvariants(s));
            expect(kindsOf(s), what).toContain(kind);
            expect(migrateState(JSON.parse(JSON.stringify(s))), what).toEqual(s);
            const {state: on, help} = named(what, () => playOn(s, i + 1));
            expect(isLive(on.hand), what).toBe(false);
            expect(conservation(on).ok, what).toBe(true);
            // The next hand was dealt and played, unless the table closed: nothing is dealt there.
            expect(on.handNo, what).toBe(on.status === 'closed' ? s.handNo : s.handNo + 1);
            if (on.status === 'closed') {
                expect(help, what).toEqual([]);
                closedAt.push(kind);
            } else if (help.length === 0) {
                asStored++;
            } else {
                withHelp++;
            }
            for (const given of help) helped[given]++;
        });
        // Ten closed, where nothing more is dealt: each game's closed table, its closing one (closed
        // as its hand ended) and its hand called off, and the three-board hand called off.
        expect(closedAt.sort()).toEqual([...GAMES.flatMap(() => ['closed', 'closing', 'voided']), 'boards-called-off'].sort());
        // Sixty-four dealt their next hand exactly as stored, on the clock alone. The other
        // twenty-two did only once somebody acted, which playOn does for them: the host starting a
        // table (three) or resuming one (four), players sitting back in (eleven), the host's yes to a
        // request waiting (one), a newcomer sitting down (seven) — a table can take more than one,
        // so these come to more than twenty-two. Each of the twenty-two shows that its table goes on
        // once people act, not that it deals on by itself; a table that stops dealing as stored
        // moves these numbers.
        expect([closedAt.length, asStored, withHelp]).toEqual([10, 64, 22]);
        expect(helped).toEqual({start: 3, resume: 4, 'sit-in': 11, approve: 1, newcomer: 7});
        // And between them the states say everything version 2's lists can, and both ends of every
        // range unheld counts.
        expect(unheld(held)).toEqual([]);
    });
});
