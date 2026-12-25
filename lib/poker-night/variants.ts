// The games poker night deals, as functions of the variant: how a hand is valued on a board, the five
// cards that play, the parts a pot is paid in and a hand's value for each, how a shown hand reads on
// each board and for each part, which betting limit applies, and the card a Triple T player's clock
// throws away for them. Pure and client-safe — the engine picks winners with partValue and the
// browser reads a shown hand with readShown, the same functions, so the page shows exactly what the
// server decided (variants.test.ts holds the two equal).
//
// Each reads its game's row of the rules table (lib/poker-night/games.GAMES) for the one property
// it turns on, never the game's id. A game whose hand is 'any-five' (Texas hold'em, and Triple T
// after its throw-away) makes the strongest five of the hole cards and the board; one whose hand is
// 'two-and-three' (PLO) uses exactly two of its hole cards with exactly three from the board. No
// call here hands the evaluator more than seven cards.

import {rankOf, type Card} from '@/lib/poker/cards';
import {evaluateCards, type HandValue} from '@/lib/poker/evaluator';
import {boardsFor, GAMES, type BettingLimit, type HandRule, type PartRule} from '@/lib/poker-night/games';
import {bestFive, bestOmaha, playsBoard} from '@/lib/poker-night/hand-name';
import type {GameConfig, Hand, Variant} from '@/lib/poker-night/types';

export type {BettingLimit} from '@/lib/poker-night/games';

export const limitOf = (v: Variant): BettingLimit => GAMES[v].limit;

// How each hand rule values a hand on one board, and which five cards play: keyed by the rule, so a
// rule the table gains does not compile until it is valued here.
type Best = {value: HandValue; cards: Card[]};
const VALUE_BY: Readonly<Record<HandRule, (hole: readonly Card[], board: readonly Card[]) => HandValue>> = {
    'any-five': (hole, board) => evaluateCards([...board, ...hole]),
    'two-and-three': (hole, board) => bestOmaha(hole, board).value,
};
const BEST_BY: Readonly<Record<HandRule, (hole: readonly Card[], board: readonly Card[]) => Best>> = {
    'any-five': (hole, board) => bestFive([...board, ...hole], hole),
    'two-and-three': (hole, board) => bestOmaha(hole, board),
};

// A hand's value on one board (at least three cards out).
export const handValue = (v: Variant, hole: readonly Card[], board: readonly Card[]): HandValue => VALUE_BY[GAMES[v].handRule](hole, board);

// The value and the five cards that play on one board.
export const bestHand = (v: Variant, hole: readonly Card[], board: readonly Card[]): Best => BEST_BY[GAMES[v].handRule](hole, board);

// ── a pot's parts ──

// What a pot is played for, part by part, in the order the parts are paid. A board part goes to the
// strongest hand on its own board; an any-board part to the strongest hand made on any ONE of the
// hand's boards. In Texas hold'em, PLO and Triple T the parts are the boards; that is those games'
// rule (games.GAMES[v].parts), not what a part is — so a part is read by its kind, and its place in
// the pot is never taken for a board. A union: a game played for something no board makes adds a
// kind here, and every reader that switches on the kind stops compiling until it says what it does.
export type PotPart = {kind: 'board'; board: number} | {kind: 'any-board'};

// Each part rule's parts for a hand on this many boards: keyed by the rule, so a rule the table
// gains does not compile until it has parts here.
const PARTS_BY: Readonly<Record<PartRule, (boards: number) => PotPart[]>> = {
    'each-board': (boards) => Array.from({length: boards}, (_, board): PotPart => ({kind: 'board', board})),
    'any-board': () => [{kind: 'any-board'}],
};

// The parts a game's pot is paid in at a showdown on this many boards, in order.
export const partsOf = (v: Variant, boards: number): PotPart[] => GAMES[v].parts.flatMap((rule) => PARTS_BY[rule](boards));

// A hand's value for one part of the pot (every board at least three cards out): on the part's own
// board, or the highest it makes on any one of them.
export const partValue = (v: Variant, part: PotPart, hole: readonly Card[], boards: readonly (readonly Card[])[]): HandValue => {
    switch (part.kind) {
        case 'board': return handValue(v, hole, boards[part.board]);
        case 'any-board': return Math.max(...boards.map((board) => handValue(v, hole, board)));
    }
};

// What a STORED pot's parts are. A pot won without a showdown is one part in every game: the last
// player in takes it whole, whatever it was played for (showdown.closeBetting). So a stored pot's
// parts are read by their kind only when it holds as many as its game pays; one stored part where
// the game pays more is the whole pot — 'whole': no board's part, and no kind's. This is the one
// place that is decided: every reader of a result asks here, and none compares the counts itself.
export type PaidAs = PotPart | {kind: 'whole'};
export const paidAs = (v: Variant, boards: number, stored: number): PaidAs[] => {
    const parts = partsOf(v, boards);
    return stored === parts.length ? parts : Array.from({length: stored}, (): PaidAs => ({kind: 'whole'}));
};

// The board a paid part is told by — the "Board 2:" of its line, the numeral its chips fly to — or
// null when it has none: only a board's part has one, and only in a pot paid on more than one board
// (a hand's only board needs no name; the whole pot and the best of any board are no board's).
export const namedBoard = (paid: readonly PaidAs[], k: number): number | null => {
    const part = paid[k];
    return part !== undefined && part.kind === 'board' && paid.filter((p) => p.kind === 'board').length > 1 ? part.board : null;
};

// ── a shown hand ──

export type BoardRead = {value: HandValue; best: Card[]};
// A hand read for one part of its game's pot: its value, the five cards that play and the board
// that made them — a board part's own board; for the best of any board, the board where the hand is
// strongest (the first of them when two make the same).
export type PartRead = {value: HandValue; best: Card[]; board: number};
export type ShownRead = {seat: number; cards: Card[]; reads: BoardRead[]; parts: PartRead[]};

const partRead = (part: PotPart, reads: readonly BoardRead[]): PartRead => {
    switch (part.kind) {
        case 'board': return {...reads[part.board], board: part.board};
        case 'any-board': {
            let board = 0;
            for (let k = 1; k < reads.length; k++) if (reads[k].value > reads[board].value) board = k;
            return {...reads[board], board};
        }
    }
};

// A shown hand read twice over, once three board cards are out and the hand holds the cards its game
// plays (a Triple T hand that never threw one away reads as nothing): `reads`, board by board — its
// value and five cards that play on each board, what the dock, the boards sheet and the log say of
// each; and `parts`, one read for each part of its game's pot (partsOf) — what it plays for that part
// and the board that made it, which is how a result names a winner's hand. Where the parts are the
// boards the two say the same.
export const readShown = (v: Variant, boards: readonly (readonly Card[])[], shown: {seat: number; cards: readonly Card[]}): ShownRead => {
    const cards = [...shown.cards];
    const readable = cards.length === GAMES[v].held && boards.length > 0 && boards.every((b) => b.length >= 3);
    const reads = readable ? boards.map((board): BoardRead => {
        const r = bestHand(v, cards, board);
        return {value: r.value, best: r.cards};
    }) : [];
    return {seat: shown.seat, cards, reads, parts: readable ? partsOf(v, boards.length).map((part) => partRead(part, reads)) : []};
};

// "Plays the board": only where a hand is any five of the cards — never where it is two-and-three
// (PLO), since two hole cards always play.
export const playsBoardFor = (v: Variant, board: readonly Card[], value: HandValue): boolean =>
    GAMES[v].handRule === 'any-five' && playsBoard(board, value);

// The card a Triple T player's clock throws away for them, from the cards alone: when two match in
// rank, the odd one out (all three alike: the last dealt); otherwise the lowest.
export const autoDiscard = (hole: readonly Card[]): Card => {
    if (hole.length !== 3) throw new RangeError(`a throw-away is one of three cards, not ${hole.length}`);
    const [a, b, c] = hole.map(rankOf);
    if (a === b) return hole[2];
    if (a === c) return hole[1];
    if (b === c) return hole[0];
    let low = 0;
    for (let i = 1; i < 3; i++) if (rankOf(hole[i]) < rankOf(hole[low])) low = i;
    return hole[low];
};

export type Mode = {variant: Variant; boards: number};

// The game a table is playing: the hand's own while there is one, else what the config deals next.
export const modeOf = (hand: Pick<Hand, 'variant' | 'boards'> | null, config: Pick<GameConfig, 'variant' | 'boards'>): Mode =>
    hand ? {variant: hand.variant, boards: hand.boards.length} : nextModeOf(config);

// What the config deals from the next hand: its game, on the boards the game runs (games.boardsFor:
// more than one only where the game's range holds it, whatever count the config was left with).
export const nextModeOf = (config: Pick<GameConfig, 'variant' | 'boards'>): Mode =>
    ({variant: config.variant, boards: boardsFor(config.variant, config.boards)});

// Between hands: the host picked another game (or board count) than the hand on the table played,
// so the next deal changes it. Never while a hand is being played, which keeps its own.
export const modeChanged = (hand: (Pick<Hand, 'variant' | 'boards'> & {phase: string}) | null, config: Pick<GameConfig, 'variant' | 'boards'>): boolean => {
    if (!hand || hand.phase !== 'complete') return false;
    const next = nextModeOf(config);
    return hand.variant !== next.variant || hand.boards.length !== next.boards;
};
