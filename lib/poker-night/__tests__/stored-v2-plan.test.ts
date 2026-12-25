// A stored version 2 table through the store's own plan.
//
// The state version moved to 3 with tables open: each holds a room document whose state says 2. The
// reader's tests show such a state reads as today's, and the planner's show what one attempt of the
// store's compare-and-set does with a room — but nothing took a document as a version 2 deploy left
// it through the calls the store makes on it, in the store's order: lib/poker-night/store.mutateRoom
// reads the document, hands its state to migrateState, builds the core (room-doc.coreFromDoc), plans
// (mutation.planMutation) and writes what the plan says (room-doc.casUpdate) behind a guard on the
// seq it read. The store opens a database, so no unit test imports it; `attempt` below is those
// calls again, and the first test holds it to the store's own text, call for call.
//
// What it shows, on states from state-v2-corpus.json, each in a document laid out by the room's own
// writer (room-doc.newRoomDoc, which the version's move did not touch) at a seq a table that has
// been played would have:
//
// - the document reads through those calls, and the state handed to the planner says today's
//   version: the stored state with its number moved and nothing else;
// - the version's move writes nothing by itself: a tick that finds nothing due plans no write, and
//   the document goes on saying 2 for as long as nobody moves;
// - the first thing that does move the table — a legal move by the seat on the clock, a card thrown
//   away, the clock's own step when it falls due — plans a write that sets the whole moved state
//   under today's number, behind a guard that still matches the document as stored: its seq is the
//   version 2 document's, untouched by the read;
// - what was written, read back through JSON as the database hands it over, is a state the reader
//   gives back as it is, and the table plays on through the same calls, every state on the way
//   keeping its invariants (fixtures.checkInvariants).
//
// Five tables are taken by name — a hand on the flop with a seat on the clock, a table between
// hands, a Triple T hand in its throw-away, PLO on three boards with a seat on the clock and in an
// all-in run-out — and then every state of the corpus is taken through the same by the clock alone.
// So that none of it passes on nothing: each test says the stored state reads 2 before it starts,
// that the write it plans moves the state, and how many writes it stood on.

import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {legalFor, snapshotFromState} from '@/lib/poker-night/betting';
import {nextDue, nextDueAt} from '@/lib/poker-night/clock';
import {STATE_VERSION} from '@/lib/poker-night/config';
import {FULL_DECK, shuffleWith, type DeckSource} from '@/lib/poker-night/deck';
import {migrateState} from '@/lib/poker-night/migrate';
import {planMutation, type Plan} from '@/lib/poker-night/mutation';
import {actionStep, appliedKey, type RoomCore, type RoomPlayer, type Step} from '@/lib/poker-night/room';
import {casUpdate, coreFromDoc, ms, newRoomDoc, publicSeq, refOf, serverRoomFromDoc, type RoomDocLean, type ServerRoom} from '@/lib/poker-night/room-doc';
import {isLive} from '@/lib/poker-night/seats';
import type {TableState, Variant} from '@/lib/poker-night/types';
import {autoDiscard} from '@/lib/poker-night/variants';
import {mulberry32} from '@/lib/random';
import {actorPid, checkInvariants, deepFreeze, nowOf} from './fixtures';
import {OWN_GAMES} from './own-games';

// ── the stored document ──

// A state as the corpus keeps it: today's fields under the number a version 2 deploy wrote.
type Stored = Omit<TableState, 'v'> & {v: number};
type Named = {kind: string; state: Stored};

const CORPUS: Named[] = (JSON.parse(readFileSync(fileURLToPath(new URL('./fixtures/state-v2-corpus.json', import.meta.url)), 'utf8')) as {states: Named[]}).states;

const ROOM_ID = '6650a1b2c3d4e5f601234567';
const AV = 'v1:fox:tangerine:ring:crown';
// A table that has been played: forty-one writes, three of them seen by their author alone, and an
// action the room remembers applying.
const SEQ = 41;
const HIDDEN = 3;
const APPLIED = [appliedKey('p1', 'before-the-deploy-0001')];

// A row for everyone the state names: its host, its seats, its hand, its requests and its ledger.
const rowsFor = (s: Stored): RoomPlayer[] => {
    const pids = new Set([s.hostPid, ...s.seats.flatMap((seat) => (seat ? [seat.pid] : [])), ...(s.hand?.seats ?? []).map((p) => p.pid), ...s.requests.map((r) => r.pid), ...s.ledger.map((row) => row.pid)]);
    return [...pids].map((pid) => ({
        pid, userId: pid === s.hostPid ? 'u-host' : null, guestId: pid === s.hostPid ? null : `guest-${pid}`.padEnd(22, 'x'), name: `Player ${pid}`, avatar: AV,
        joinedAt: s.createdAt, banned: false, nudge: 0,
    }));
};

// The document a version 2 deploy left: the room's own writer lays it out around the stored state
// (nothing in it reads the state's number), last written at `at`, as a lean read hands it over —
// the driver's Dates, the id as an object — and frozen all the way down, so a read or a plan that
// wrote into it would throw.
const storedDoc = (state: Stored, at: number): RoomDocLean => {
    const core: RoomCore = {
        id: ROOM_ID, code: 'K7QXM4', env: 'production', hostUserId: 'u-host', state: state as unknown as TableState, players: rowsFor(state),
        bannedKeys: [], seen: {}, peopleV: 4,
    };
    return deepFreeze({...structuredClone(newRoomDoc(core, at)), _id: {toString: () => ROOM_ID}, seq: SEQ, hiddenCommits: HIDDEN, applied: [...APPLIED]} as RoomDocLean);
};

// The number a document's state says, whatever it is.
const saysOf = (doc: RoomDocLean): unknown => (doc.state as {v?: unknown}).v;

// ── one attempt, as the store makes it ──

type Request = {receivedAt: number; now: number; pid?: string; actionId?: string};
type Write = {filter: {_id: string; env: string; seq: number}; update: ReturnType<typeof casUpdate>['update']};
type Attempt =
    | {kind: 'refused'; code: string; handed: TableState}
    | {kind: 'duplicate' | 'unchanged'; handed: TableState; room: ServerRoom}
    | ({kind: 'commit'; handed: TableState; plan: Extract<Plan, {kind: 'commit'}>} & Write);

// store.mutateRoom's lines between its read and its write, with the document, the clock and the
// deck handed in: the key of the action id, the state through the reader, the core, the plan, and
// for a plan that commits the update and the guard it is written behind. (The store answers a state
// the reader refuses before it plans; every state here reads.)
const attempt = (doc: RoomDocLean, step: Step | null, opts: Request, source: DeckSource): Attempt => {
    const ref = refOf(doc);
    const now = opts.now;
    const key = opts.pid && opts.actionId ? appliedKey(opts.pid, opts.actionId) : null;
    const state = migrateState(doc.state);
    if (state === null) throw new Error('the stored state could not be read');
    const core = coreFromDoc(doc, state);
    const plan = planMutation({
        core, step, applied: doc.applied ?? [], key, by: opts.pid ?? null, lastActivityAt: ms(doc.lastActivityAt), receivedAt: opts.receivedAt, now,
        source,
    });
    if (plan.kind === 'refused') return {kind: 'refused', code: plan.code, handed: state};
    if (plan.kind === 'duplicate' || plan.kind === 'unchanged') return {kind: plan.kind, handed: state, room: serverRoomFromDoc(doc, core, now)};
    const closedAt = doc.closedAt ? ms(doc.closedAt) : null;
    const write = casUpdate(plan.core, {applied: plan.applied, now, closedAt, pruned: plan.join?.pruned ?? [], visible: plan.visible});
    return {kind: 'commit', handed: state, plan, filter: {_id: ref.id, env: ref.env, seq: doc.seq}, update: write.update};
};

const commitOf = (a: Attempt, what: string): Extract<Attempt, {kind: 'commit'}> => {
    if (a.kind !== 'commit') throw new Error(`${what}: no write planned (${a.kind}${a.kind === 'refused' ? `, ${a.code}` : ''})`);
    return a;
};

// The write as the database applies it to the document it holds: nothing where the guard does not
// match (null: another writer got there first), else the fields set and the counts moved on, the
// state as plain JSON, which is how it comes back.
const applied = (held: RoomDocLean, {filter, update}: Write): RoomDocLean | null => {
    if (String(held._id) !== filter._id || held.env !== filter.env || held.seq !== filter.seq) return null;
    const next: Record<string, unknown> = {...held, ...update.$set, state: JSON.parse(JSON.stringify(update.$set.state))};
    for (const [field, by] of Object.entries(update.$inc)) next[field] = (((held as Record<string, unknown>)[field] as number | undefined) ?? 0) + by;
    return next as RoomDocLean;
};

// A planned write, held to what every write of a table must be and applied: the whole state under
// today's number, behind a guard on the id, the env and the seq of the document as it is held —
// which then matches — and nothing unset (only a join drops a field). The document after it holds a
// state the reader hands back as it is, the very object, equal to what was written, with every
// invariant kept. Handed back frozen, for the next attempt.
const landed = (held: RoomDocLean, a: Extract<Attempt, {kind: 'commit'}>, what: string): RoomDocLean => {
    expect(a.update.$set.state.v, what).toBe(STATE_VERSION);
    expect(a.filter, what).toEqual({_id: ROOM_ID, env: 'production', seq: held.seq});
    expect(a.update, what).not.toHaveProperty('$unset');
    const after = applied(held, a);
    expect(after, `${what}: the guard matches the document held`).not.toBeNull();
    expect(after!.seq, what).toBe(held.seq + 1);
    expect(publicSeq(after!), what).toBe(publicSeq(held) + (a.plan.visible ? 1 : 0));
    const read = migrateState(after!.state);
    expect(read, what).toBe(after!.state);
    expect(read, what).toEqual(a.update.$set.state);
    checkInvariants(read!);
    return deepFreeze(after!);
};

// ── a table, opened as the store opens it ──

// Decks shuffled from a seed: the same seed, the same cards.
const seeded = (seed: number): DeckSource => {
    const random = mulberry32(seed);
    return {deck: () => shuffleWith(FULL_DECK, (max) => Math.floor(random() * max)), draw: () => Math.floor(random() * 1e6)};
};

// The moment a stored state was last written, near enough: when its seat went on the clock or its
// throw-away opened, and never as late as what it has due next (a street, a deal), so a request
// arriving then finds the clock with nothing to do.
const lastWriteOf = (s: TableState): number => {
    const due = nextDueAt(s);
    return due === null ? nowOf(s) : Math.min(nowOf(s), due - 1);
};

type Table = {what: string; raw: Stored; at: number; stored: RoomDocLean; handed: TableState};

// A corpus state in its document, read once as the store reads it: the file says 2, the document
// says 2, and the state the planner is handed says today's version — the stored state key for key,
// its number moved and nothing else — with the document left as it was.
const opened = ({kind, state: raw}: Named, k: number): Table => {
    const what = `state-v2-corpus.json ${k} (${kind})`;
    expect(raw.v, what).toBe(2);
    const today = migrateState(structuredClone(raw));
    expect(today, what).not.toBeNull();
    const at = lastWriteOf(today!);
    const stored = storedDoc(raw, at);
    expect(saysOf(stored), what).toBe(2);
    expect(stored.state, what).toEqual(raw);
    const a = attempt(stored, null, {receivedAt: at, now: at}, seeded(k));
    expect(a.handed.v, what).toBe(STATE_VERSION);
    expect(a.handed, what).toStrictEqual({...raw, v: STATE_VERSION});
    expect(JSON.stringify(a.handed), what).toBe(JSON.stringify({...raw, v: STATE_VERSION}));
    expect(saysOf(stored), what).toBe(2);
    return {what, raw, at, stored, handed: a.handed};
};

// The one state of a kind, in a game.
const tableOf = (kind: string, game: Variant): Table => {
    const found = CORPUS.flatMap((entry, k) => (entry.kind === kind && entry.state.config.variant === game ? [opened(entry, k)] : []));
    expect(found, `${kind} in ${game}`).toHaveLength(1);
    return found[0];
};

// A tick that finds nothing due: no write is planned — the version's move alone is none — and the
// room answered holds today's state at the document's own public seq. The document still says 2.
const quiet = (t: Table): void => {
    const a = attempt(t.stored, null, {receivedAt: t.at, now: t.at}, seeded(0));
    expect(a.kind, t.what).toBe('unchanged');
    if (a.kind !== 'unchanged') return;
    expect(a.room.core.state, t.what).toBe(a.handed);
    expect(a.room.core.state.v, t.what).toBe(STATE_VERSION);
    expect(a.room.seq, t.what).toBe(SEQ - HIDDEN);
    expect(saysOf(t.stored), t.what).toBe(2);
};

// The first write a stored table gets: planned from the version 2 document, its guard the seq that
// document holds, its state moved on from the one the planner was handed (never the number alone),
// and the same write against a document another writer has moved since matching nothing.
const firstWrite = (t: Table, a: Attempt): {held: RoomDocLean; state: TableState} => {
    const write = commitOf(a, t.what);
    expect(saysOf(t.stored), t.what).toBe(2);
    expect(write.plan.refusal, t.what).toBeNull();
    expect(write.filter.seq, t.what).toBe(SEQ);
    expect(JSON.stringify(write.update.$set.state), t.what).not.toBe(JSON.stringify(write.handed));
    expect(applied({...t.stored, seq: SEQ + 1}, write), t.what).toBeNull();
    const held = landed(t.stored, write, t.what);
    expect(held.seq, t.what).toBe(SEQ + 1);
    expect(saysOf(held), t.what).toBe(STATE_VERSION);
    return {held, state: write.update.$set.state};
};

// ── what a table does next ──

const THINK_MS = 1500;
const idOf = (n: number): string => `stored-v2-plan-${String(n).padStart(6, '0')}`;

// The next request a table gets, a moment's thought after `since`: the seat on the clock checks, or
// calls where it cannot; in a throw-away, the first player still to throw throws the card the clock
// would; otherwise the clock's tick at the time something falls due. Null where the table waits for
// its people.
const nextRequest = (state: TableState, since: number, n: number): {step: Step | null; opts: Request} | null => {
    const hand = state.hand;
    if (isLive(hand) && hand.phase === 'betting' && hand.actor !== null) {
        const pid = actorPid(state);
        const at = Math.max(since, nowOf(state)) + THINK_MS;
        const legal = legalFor(snapshotFromState(state), hand.actor)!;
        return {step: actionStep({actionId: idOf(n), type: 'act', turn: state.turn, move: {kind: legal.check ? 'check' : 'call'}}, pid), opts: {receivedAt: at, now: at, pid, actionId: idOf(n)}};
    }
    if (isLive(hand) && hand.phase === 'discard') {
        const p = hand.seats.find((q) => !q.folded && q.hole.length === OWN_GAMES[hand.variant].dealt)!;
        const at = Math.max(since, nowOf(state)) + THINK_MS;
        return {step: actionStep({actionId: idOf(n), type: 'discard', turn: state.turn, card: autoDiscard(p.hole)}, p.pid), opts: {receivedAt: at, now: at, pid: p.pid, actionId: idOf(n)}};
    }
    const due = nextDueAt(state);
    return due === null ? null : {step: null, opts: {receivedAt: Math.max(since, due), now: Math.max(since, due)}};
};

// The table played on from a document already written under today's number: up to `most` requests,
// each through the store's calls on the document as the last one left it, each a write that lands.
// Hands back the document, the state it holds, the time of its last write and how many it took.
type Played = {held: RoomDocLean; state: TableState; now: number; writes: number};
const playedOn = (t: Table, from: RoomDocLean, since: number, most: number, seed: number): Played => {
    const source = seeded(seed);
    let held = from;
    let now = since;
    let writes = 0;
    for (; writes < most; writes++) {
        const next = nextRequest(migrateState(held.state)!, now, held.seq);
        if (next === null) break;
        // Counted from the deploy: the stored document's first write is 1.
        const what = `${t.what}, write ${held.seq - SEQ + 1}`;
        const write = commitOf(attempt(held, next.step, next.opts, source), what);
        expect(write.plan.refusal, what).toBeNull();
        held = landed(held, write, what);
        now = next.opts.now;
    }
    return {held, state: migrateState(held.state)!, now, writes};
};

describe('the store\'s attempt', () => {
    it('is replayed here call for call: these are mutateRoom\'s own words, in its order', () => {
        const source = readFileSync(fileURLToPath(new URL('../store.ts', import.meta.url)), 'utf8');
        const CALLS = [
            'const key = opts.pid && opts.actionId ? appliedKey(opts.pid, opts.actionId) : null;',
            'const state = migrateState(doc.state);',
            'const core = coreFromDoc(doc, state);',
            'const plan = planMutation({',
            'core, step, applied: doc.applied ?? [], key, by: opts.pid ?? null, lastActivityAt: ms(doc.lastActivityAt), receivedAt: opts.receivedAt, now,',
            'if (plan.kind === \'refused\') return refused(plan.code);',
            'if (plan.kind === \'duplicate\' || plan.kind === \'unchanged\') {',
            'const room = serverRoomFromDoc(doc, core, now);',
            'const closedAt = doc.closedAt ? ms(doc.closedAt) : null;',
            'const write = casUpdate(plan.core, {applied: plan.applied, now, closedAt, pruned: plan.join?.pruned ?? [], visible: plan.visible});',
            'const written = await PokerRoom.updateOne({_id: ref.id, env: ref.env, seq: doc.seq}, write.update);',
        ];
        let from = source.indexOf('export const mutateRoom = ');
        expect(from).toBeGreaterThan(-1);
        for (const call of CALLS) {
            const at = source.indexOf(call, from);
            expect(at, `the store no longer says "${call}" here: attempt() in this file is to follow it`).toBeGreaterThan(-1);
            from = at + call.length;
        }
    });
});

describe('a stored version 2 table, through the store\'s plan', () => {
    it('a hand on the flop with a seat on the clock: nothing is written until that seat moves, and its move is written under today\'s number', () => {
        const t = tableOf('flop', 'holdem');
        expect(t.handed.hand).toMatchObject({variant: 'holdem', phase: 'betting', street: 'flop', actor: 2});
        quiet(t);
        // The seat on the clock checks or calls, a moment after its turn came.
        const pid = actorPid(t.handed);
        const move = nextRequest(t.handed, t.at, 1)!;
        expect(move.opts.pid).toBe(pid);
        const {held, state} = firstWrite(t, attempt(t.stored, move.step, move.opts, seeded(1)));
        // The move is the table's: a line more in the hand's log, the turn passed on, and the room
        // remembers its id beside the one it held before the deploy.
        expect(state.hand!.log.length + state.hand!.logDropped).toBe(t.handed.hand!.log.length + t.handed.hand!.logDropped + 1);
        expect(state.turn).toBe(t.handed.turn + 1);
        expect(held.applied).toEqual([...APPLIED, appliedKey(pid, idOf(1))]);
        // The same request again is a repeat: answered, not applied.
        expect(attempt(held, move.step, move.opts, seeded(1)).kind).toBe('duplicate');
        // And the table plays on: this hand to its showdown, the next dealt and played, a third begun.
        const on = playedOn(t, held, move.opts.now, 12, 1);
        expect(on.writes).toBe(12);
        expect(on.held.seq).toBe(SEQ + 13);
        expect(on.state.handNo).toBe(t.handed.handNo + 2);
    });

    it('a table between hands: nothing is written until the next deal falls due, and the deal is written under today\'s number', () => {
        const t = tableOf('complete-showdown', 'holdem');
        expect(t.handed.hand).toMatchObject({phase: 'complete'});
        expect(nextDue(t.handed)).toEqual({kind: 'start', at: t.handed.nextHandAt});
        // A moment before the deal: nothing due.
        expect(t.at).toBe(t.handed.nextHandAt! - 1);
        quiet(t);
        const due = t.handed.nextHandAt!;
        const {held, state} = firstWrite(t, attempt(t.stored, null, {receivedAt: due, now: due}, seeded(2)));
        expect(state.handNo).toBe(t.handed.handNo + 1);
        expect(state.hand).toMatchObject({no: state.handNo, startedAt: due, variant: 'holdem', phase: 'betting', street: 'preflop'});
        // The clock's write carries no action id: the ring is as the deploy found it.
        expect(held.applied).toEqual(APPLIED);
        // The hand dealt under today's number is played: past the flop in eight moves.
        const on = playedOn(t, held, due, 8, 2);
        expect(on.writes).toBe(8);
        expect(on.state.handNo).toBe(t.handed.handNo + 1);
        expect(on.state.hand!.boards[0].length).toBeGreaterThanOrEqual(3);
    });

    it('a Triple T hand in its throw-away: nothing is written until a card is thrown, and the throw is written under today\'s number', () => {
        const t = tableOf('discard-open', 'triple-t');
        expect(t.handed.hand).toMatchObject({variant: 'triple-t', phase: 'discard', actor: null, discards: []});
        const dealtIn = t.handed.hand!.seats.filter((p) => !p.folded);
        expect(dealtIn.map((p) => p.hole.length)).toEqual([3, 3, 3, 3]);
        quiet(t);
        const thrown = nextRequest(t.handed, t.at, 1)!;
        const {held, state} = firstWrite(t, attempt(t.stored, thrown.step, thrown.opts, seeded(3)));
        // One card thrown away, by the player who sent it, who holds two now.
        expect(state.hand!.discards).toHaveLength(1);
        const [seat, card] = state.hand!.discards[0];
        expect(state.seats[seat]!.pid).toBe(thrown.opts.pid);
        expect(t.handed.hand!.seats.find((p) => p.seat === seat)!.hole).toContain(card);
        expect(state.hand!.seats.find((p) => p.seat === seat)!.hole).toHaveLength(2);
        expect(state.hand!.phase).toBe('discard');
        // The other three throw, which opens the betting, and the hand is played with the two kept.
        const on = playedOn(t, held, thrown.opts.now, 12, 3);
        expect(on.writes).toBe(12);
        expect(on.state.hand).toMatchObject({no: t.handed.hand!.no, phase: 'betting'});
        expect(on.state.hand!.discards).toHaveLength(4);
        expect(on.state.hand!.seats.map((p) => p.hole.length)).toEqual([2, 2, 2, 2]);
    });

    it('PLO on three boards with a seat on the clock: its move is written under today\'s number, and the showdown pays each pot board by board', () => {
        const t = tableOf('plo-3-live', 'plo');
        expect(t.handed.hand).toMatchObject({variant: 'plo', phase: 'betting', street: 'flop', actor: 3});
        expect(t.handed.hand!.boards.map((board) => board.length)).toEqual([3, 3, 3]);
        quiet(t);
        const move = nextRequest(t.handed, t.at, 1)!;
        const {held, state} = firstWrite(t, attempt(t.stored, move.step, move.opts, seeded(4)));
        // Three runs as stored, and a line more in the log.
        expect(state.hand!.deck).toEqual(t.handed.hand!.deck);
        expect(state.hand!.boards).toHaveLength(3);
        expect(state.hand!.log.length + state.hand!.logDropped).toBe(t.handed.hand!.log.length + t.handed.hand!.logDropped + 1);
        // Checked down to the river: a pot paid in three parts, a board each.
        const shown = playedOn(t, held, move.opts.now, 7, 4);
        expect(shown.writes).toBe(7);
        expect(shown.state.hand).toMatchObject({no: t.handed.hand!.no, phase: 'complete'});
        expect(shown.state.hand!.boards.map((board) => board.length)).toEqual([5, 5, 5]);
        expect(shown.state.hand!.result!.pots.map((pot) => [pot.winners.length, pot.shares.length])).toEqual([[3, 3]]);
        // And the next hand is dealt on three boards and played to its flop.
        const on = playedOn(t, shown.held, shown.now, 5, 40);
        expect(on.writes).toBe(5);
        expect(on.state.handNo).toBe(t.handed.handNo + 1);
        expect(on.state.hand).toMatchObject({variant: 'plo', street: 'flop'});
        expect(on.state.hand!.boards.map((board) => board.length)).toEqual([3, 3, 3]);
    });

    it('PLO on three boards in an all-in run-out: nothing is written until the next street falls due, and the clock\'s street is written under today\'s number', () => {
        const t = tableOf('boards-runout', 'plo');
        expect(t.handed.hand).toMatchObject({variant: 'plo', phase: 'runout', street: 'flop', actor: null});
        expect(nextDue(t.handed)).toEqual({kind: 'street', at: t.handed.hand!.nextStreetAt});
        quiet(t);
        const due = t.handed.hand!.nextStreetAt!;
        const {held, state} = firstWrite(t, attempt(t.stored, null, {receivedAt: due, now: due}, seeded(5)));
        // The turn, on every board at once, over the flops as stored.
        expect(state.hand).toMatchObject({phase: 'runout', street: 'turn'});
        expect(state.hand!.boards.map((board) => board.length)).toEqual([4, 4, 4]);
        expect(state.hand!.boards.map((board) => board.slice(0, 3))).toEqual(t.handed.hand!.boards);
        // The river and the showdown come with the clock's next step: two pots, three parts each.
        const shown = playedOn(t, held, due, 1, 5);
        expect(shown.writes).toBe(1);
        expect(shown.state.hand).toMatchObject({phase: 'complete', street: 'river'});
        expect(shown.state.hand!.result!.pots.map((pot) => [pot.winners.length, pot.shares.length])).toEqual([[3, 3], [3, 3]]);
        // Then the next deal.
        const on = playedOn(t, shown.held, shown.now, 2, 50);
        expect(on.writes).toBe(2);
        expect(on.state.handNo).toBe(t.handed.handNo + 1);
    });

    it('every state the corpus keeps: read as today\'s, nothing written while nothing is due, and the clock\'s next step written under today\'s number and played on', () => {
        const CLOCK_STEPS = 6;
        const first = {timeout: 0, street: 0, start: 0};
        let waiting = 0;
        let writes = 0;
        CORPUS.forEach((entry, k) => {
            const t = opened(entry, k);
            quiet(t);
            const due = nextDue(t.handed);
            if (due === null) {
                // Closed, paused between hands, not started or short of players: the clock has
                // nothing for it, a minute on as now.
                expect(attempt(t.stored, null, {receivedAt: t.at + 60_000, now: t.at + 60_000}, seeded(k)).kind, t.what).toBe('unchanged');
                waiting++;
                return;
            }
            // What falls due — a turn's timeout or a throw-away's, a street, a deal — when the
            // clock leader's tick finds it, then on by the clock alone for a few steps more.
            first[due.kind]++;
            const source = seeded(k + 1000);
            let now = nextDueAt(t.handed)!;
            let held = firstWrite(t, attempt(t.stored, null, {receivedAt: now, now}, seeded(k))).held;
            for (let steps = 1; steps < CLOCK_STEPS; steps++) {
                const next = nextDueAt(migrateState(held.state)!);
                if (next === null) break;
                now = Math.max(now, next);
                const what = `${t.what}, write ${held.seq - SEQ + 1}`;
                held = landed(held, commitOf(attempt(held, null, {receivedAt: now, now}, source), what), what);
            }
            writes += held.seq - SEQ;
        });
        expect(CORPUS).toHaveLength(96);
        expect(waiting).toBe(20);
        expect(first).toEqual({timeout: 50, street: 6, start: 20});
        // Seventy-six tables, most of them good for all six of the clock's steps.
        expect(writes).toBeGreaterThanOrEqual(300);
    }, 30_000);
});
