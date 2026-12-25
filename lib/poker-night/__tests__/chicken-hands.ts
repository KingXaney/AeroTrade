// Chicken hands as a table holds them, for the tests of everything that settles and reads one. No
// deploy deals the game yet (lib/poker-night/config ENABLED leaves its id out), so a test meets a
// hand of it the way this build would: after a rollback from the build that deals it, a table still
// holding one mid-play. Each is PLO dealt on three boards by the engine itself, from a stacked deck
// at fixtures.table, and then relabelled as stored — the hand's game and the config's become chicken
// (the config's boards three, the only count the game runs) — and every step from there is the
// engine's again: the betting, the run-out, the showdown, the pay-out.
//
// The game pays one part a pot: the whole pot to the strongest hand made on any one of the three
// boards — exactly two of the four cards held with exactly three of ONE board. The named hands below
// are the cases a table meets, each with what its cards make written beside it.

import type {GameConfig, Move, TableState} from '@/lib/poker-night/types';
import {C, F, R, X, deal, moves, runOut, table} from './fixtures';

export type ChickenDeal = {holes: Record<number, string>; boards: [string, string, string]};

// The stored state relabelled: a copy whose hand (when it has one) and config name chicken.
export const asChicken = (s: TableState): TableState => {
    const next = structuredClone(s);
    if (next.hand) next.hand.variant = 'chicken';
    next.config = {...next.config, variant: 'chicken', boards: 3};
    return next;
};

// Three players (seat 0 the small blind, 1 the big blind, 2 the button, first to act before the
// flop; hand order 0, 1, 2) dealt a chicken hand from the named cards.
export const dealChicken = (stacks: [number, number, number], spec: ChickenDeal, config: Partial<GameConfig> = {}): TableState =>
    asChicken(deal(table({0: stacks[0], 1: stacks[1], 2: stacks[2]}, {config: {...config, variant: 'plo', boards: 3}, lastBigBlind: 0}), spec));

// Seat 0 loses board 1 (fours full of fives against four nines) and board 2 (a pair of eights
// against eights full of sevens) and makes a royal flush on board 3: the strongest hand on any
// board. Seat 1's best is the four nines of board 1; seat 2's an ace-high flush on board 3.
export const THIRD_BOARD: ChickenDeal = {
    holes: {0: 'JsTs4h5h', 1: '9c9d8h7h', 2: '6c6d2s3s'},
    boards: ['9h9s4c4d5c', '8d8c7d7c2h', 'AsKsQs2d3c'],
};

// Seat 0 makes three aces with a king and a queen on board 2 and the very same on board 3 (two pair
// on board 1): one value, made twice. Seat 1's best is three kings, seat 2's three nines.
export const SAME_ON_TWO: ChickenDeal = {
    holes: {0: 'AhAd7c2c', 1: 'KsKd8s4d', 2: '9c9s5d2h'},
    boards: ['JsTs6h6d3h', 'AsKcQd9h4s', 'AcKhQs8d5c'],
};

// Seats 0 and 1 make the same ace-high straight — seat 0 on board 1 (ace and king held), seat 1 on
// board 3 (queen and jack held) — and nothing as strong anywhere else. Seat 2 folds before the flop
// what would have been a full house on board 2: a folded hand wins nothing.
export const TIED: ChickenDeal = {
    holes: {0: 'AhKd2c2d', 1: 'QcJh4c4d', 2: '8s8d7c5c'},
    boards: ['QsJdTc7h3s', '9s9h6d5s8c', 'AsKhTd6c3d'],
};

// Blinds of 1 and 2 with an ante of 1: three antes and two blinds of two make a pot of seven.
const ODD: Partial<GameConfig> = {smallBlind: 1, bigBlind: 2, buyInMin: 2, buyInMax: 1000, ante: 1};

// A hand to play: the table as dealt, and each move by whoever is on the clock, in turn.
export type ChickenScript = {start: () => TableState; script: readonly Move[]};

// Everyone in for the big blind and checked down: one pot of 60.
const CHECK_DOWN: readonly Move[] = [C, C, X, X, X, X, X, X, X, X, X, X];

// (a) One pot of 60 to seat 0, on the royal flush of board 3 — having lost boards 1 and 2.
export const THIRD_BOARD_WINS: ChickenScript = {start: () => dealChicken([1000, 1000, 1000], THIRD_BOARD), script: CHECK_DOWN};

// (b) One pot of 60 to seat 0, on three aces made on boards 2 and 3 alike.
export const SAME_ON_TWO_WINS: ChickenScript = {start: () => dealChicken([1000, 1000, 1000], SAME_ON_TWO), script: CHECK_DOWN};

// (c) The button folds and the blinds check it down: a pot of seven between seats 0 and 1, four to
// seat 0 — the first of them left of the button — and three to seat 1.
export const TIED_ODD_CHIP: ChickenScript = {start: () => dealChicken([100, 100, 100], TIED, ODD), script: [F, C, X, X, X, X, X, X, X]};

// (d) Stacks of 100, 300 and 500 all in before the flop (pot-limit raises to 70, 100 and 300, and a
// call): a main pot of 300 every seat may win and a side pot of 400 between seats 1 and 2. The main
// pot is seat 0's, on the royal flush of board 3; the side pot seat 1's, on the four nines of board 1.
export const SIDE_POT_APART: ChickenScript = {start: () => dealChicken([100, 300, 500], THIRD_BOARD), script: [R(70), R(100), R(300), C]};

// (e) Both the others fold before the flop: the big blind takes the pot without a showdown.
export const FOLDED_BEFORE_FLOP: ChickenScript = {start: () => dealChicken([1000, 1000, 1000], THIRD_BOARD), script: [F, F]};

// Checked to the river, where the small blind bets 40 and both the others fold: seat 0 takes the pot
// without a showdown, every board full.
export const FOLDED_ON_RIVER: ChickenScript = {
    start: () => dealChicken([1000, 1000, 1000], THIRD_BOARD), script: [C, C, X, X, X, X, X, X, X, R(40), F, F],
};

// The hand played to its end: every move, then an all-in's run-out on its own clock.
export const played = ({start, script}: ChickenScript): TableState => runOut(moves(start(), ...script));

// The hand a move short of its end, and the move that ends it: for what is read between two views.
export const lastMove = ({start, script}: ChickenScript): {before: TableState; move: Move} =>
    ({before: moves(start(), ...script.slice(0, -1)), move: script[script.length - 1]});
