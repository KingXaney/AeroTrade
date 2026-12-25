// The games poker night knows, as one table: what each deals and holds, how a hand is made, the
// limit it bets, the boards it runs, how its pot is paid, the step a hand takes besides its betting,
// the cards a deal keeps back and the seats. Data and types, with the few readers that only read
// it. Pure and client-safe; it loads nothing at run time, so lib/poker-night/config — and through
// it everything else — may read it.
//
// This is the one place a game is told from another by its id, and it does that by its keys alone.
// Everything else reads the property it depends on — GAMES[variant].limit, .handRule, .boards —
// and never the id: no `variant === 'plo'`, no helper that hides one behind a name, no card count
// standing in for a game. lib/poker-night/__tests__/games-guard.test.ts reads the source for the
// first two from the other side: there an id may be written only as data — a property's value or
// key, one of the config's and the migration's own lists of ids, a type, a JSX attribute — so no
// comparison, list or helper of one's own can name a game. A count standing in for a game, and an
// id reached through a name that holds it as data, are past the guard and review's to hold.
// GAMES is keyed by every Variant, so a new id does not compile until it has a row, and the tests
// keep a table of their own, typed by hand, which games.test.ts holds this one equal to.

import type {BoardCount, Variant} from '@/lib/poker-night/types';

// How five cards make a hand: the strongest five of the cards held and the board together, or
// exactly two of the cards held with exactly three of one board (Omaha's rule).
export type HandRule = 'any-five' | 'two-and-three';

export type BettingLimit = 'no-limit' | 'pot-limit';

// What the pot is played for, in the order its parts are paid. 'each-board': a part a board the
// hand runs, each to the strongest hand on that board. 'any-board': one part, the whole pot, to the
// strongest hand on any one of the boards.
export type PartRule = 'each-board' | 'any-board';

// A step a hand takes besides its betting rounds. 'throw-away': once the blinds are posted and
// before any betting, every player still in throws one card away, all at the same time.
export type ExtraStep = 'throw-away';

export type GameRules = {
    readonly dealt: number; // the cards each player is dealt
    readonly held: number; // the cards each holds at the end: the ones that play
    readonly handRule: HandRule;
    readonly limit: BettingLimit;
    readonly boards: {readonly min: BoardCount; readonly max: BoardCount}; // the boards a table of it may run
    readonly parts: readonly PartRule[];
    readonly step: ExtraStep | null;
    readonly keptBack: number; // the cards a deal sets aside, beyond the hands and the boards
    readonly seats: {readonly min: number; readonly max: number};
};

export const GAMES: Readonly<Record<Variant, GameRules>> = {
    holdem: {
        dealt: 2, held: 2, handRule: 'any-five', limit: 'no-limit', boards: {min: 1, max: 1},
        parts: ['each-board'], step: null, keptBack: 0, seats: {min: 2, max: 9},
    },
    plo: {
        dealt: 4, held: 4, handRule: 'two-and-three', limit: 'pot-limit', boards: {min: 1, max: 3},
        parts: ['each-board'], step: null, keptBack: 0, seats: {min: 2, max: 9},
    },
    'triple-t': {
        dealt: 3, held: 2, handRule: 'any-five', limit: 'no-limit', boards: {min: 1, max: 1},
        parts: ['each-board'], step: 'throw-away', keptBack: 0, seats: {min: 2, max: 9},
    },
    chicken: {
        dealt: 4, held: 4, handRule: 'two-and-three', limit: 'pot-limit', boards: {min: 3, max: 3},
        parts: ['any-board'], step: null, keptBack: 0, seats: {min: 2, max: 9},
    },
};

// The one rule for a board count: the boards a table of this game runs when asked for `asked` — a
// count outside the game's range becomes the nearest in it. The config's merge and its check, the
// next game's name, the deal, both forms and the board picker all read it, so none of them can say
// another count.
export const boardsFor = (variant: Variant, asked: BoardCount): BoardCount => {
    const {min, max} = GAMES[variant].boards;
    return asked < min ? min : asked > max ? max : asked;
};

// Whether the game offers a choice of boards: its range holds more than one count.
export const offersBoards = (variant: Variant): boolean => GAMES[variant].boards.min < GAMES[variant].boards.max;

// Whether a hand of this many cards holds more than its game plays: one still to lose a card to the
// game's extra step (three, before the throw-away).
export const holdsExtra = (variant: Variant, cards: number): boolean => cards > GAMES[variant].held;

// The cards one deal takes: every seat's hand, five a board, and the cards kept back.
export const cardsFor = (rules: GameRules, seats: number, boards: number): number => rules.dealt * seats + 5 * boards + rules.keptBack;
