// The tests' own table of the games a poker night state may name: typed by hand from the design's
// (docs/specs/2026-12-22-poker-night-chicken-and-drawmaha.md, "One rules table") and read from
// nowhere, so what a test checks against never moves with the code it checks. games.test.ts holds
// lib/poker-night/games.GAMES equal to it, row for row; a test that needs a game's number reads it
// here or types it, never from GAMES.
//
// For each game: the cards a player is dealt and the cards held at the end (the ones that play);
// how five of them make a hand (the strongest five of the hand and the board, or exactly two of the
// hand with exactly three of one board); the limit; the boards a table of it may run; the pot's
// parts, in the order they are paid (one a board, or one for the whole pot to the strongest hand on
// any board); the step a hand takes besides its betting; the cards a deal keeps back; the seats.

export const OWN_IDS = ['holdem', 'plo', 'triple-t', 'chicken'] as const;

export const OWN_GAMES = {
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
} as const;

// The board count a table of each game runs when asked for one, two or three: a count outside the
// game's range becomes the nearest in it.
export const OWN_BOARDS = {
    holdem: [1, 1, 1],
    plo: [1, 2, 3],
    'triple-t': [1, 1, 1],
    chicken: [3, 3, 3],
} as const;
