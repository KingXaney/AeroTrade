// The config's rules as they stand at state version 3: every game the stored shape takes, each on
// the board counts it runs; what this deploy deals (ENABLED: Texas hold'em, PLO on one to three
// boards and Triple T — the gate of the input paths and of the deal, never of the stored shape);
// more than one board for PLO alone of the games dealt here; every deal within one deck; a patch
// laid over a config — a game named with no board count takes the count it runs, a count named is
// laid on as asked and left to the check, a name that is no game is left for the check to refuse,
// and the game and its boards stay the last two keys; the rebuy policy's two values; the
// throw-away's clock and how long a result shows. And the id held back: chicken is in the list of
// games a stored config may name, and out of what is open, so no input path takes it and nothing
// deals it. A board count is held to the range its game's row of the rules table gives
// (lib/poker-night/games): chicken's is three boards and no fewer.

import {describe, expect, it} from 'vitest';
import {
    cardsNeeded, checkConfig, dealable, DEFAULT_CONFIG, discardMs, DISCARD_MAX_SECONDS, ENABLED, GameConfigSchema, HOLE_CARDS, mergeConfig,
    PLAYING_CARDS, REBUY_POLICIES, revealMs, STATE_VERSION, TABLE_LIMITS, VARIANTS,
} from '@/lib/poker-night/config';
import type {GameConfig} from '@/lib/poker-night/types';

const issues = (input: unknown): string[] => {
    const checked = checkConfig(input);
    return checked.ok ? [] : checked.issues.map((i) => `${i.path} ${i.message}`);
};

describe('the games a config names', () => {
    it('fits every game, board count and seat count in one deck: at most 51 cards', () => {
        let most = 0;
        for (const variant of VARIANTS) {
            for (const boards of [1, 2, 3] as const) {
                for (let seats = TABLE_LIMITS.seats.min; seats <= TABLE_LIMITS.seats.max; seats++) {
                    const n = cardsNeeded({variant, boards, seats});
                    expect(n).toBe(HOLE_CARDS[variant] * seats + 5 * boards);
                    most = Math.max(most, n);
                }
            }
        }
        expect(most).toBe(51);
    });

    it('stores every game and board count, but deals only what is open here', () => {
        expect(ENABLED.variants).toEqual(['holdem', 'plo', 'triple-t']);
        expect(ENABLED.boards).toBe(3);
        const plo3: GameConfig = {...DEFAULT_CONFIG, variant: 'plo', boards: 3};
        const tripleT: GameConfig = {...DEFAULT_CONFIG, variant: 'triple-t'};
        // The stored shape takes them (a rollback never closes a table that plays one)...
        expect(GameConfigSchema.safeParse(plo3).success).toBe(true);
        expect(GameConfigSchema.safeParse(tripleT).success).toBe(true);
        // ...the input paths and the deal only what is open: everything, here.
        expect(issues(plo3)).toEqual([]);
        expect(issues(tripleT)).toEqual([]);
        expect(dealable(plo3)).toBe(true);
        expect(checkConfig(plo3)).toEqual({ok: true, config: plo3});
        expect(dealable({...plo3, boards: 4 as 3})).toBe(false);
        expect(dealable(tripleT)).toBe(true);
        expect(checkConfig(tripleT)).toEqual({ok: true, config: tripleT});
        // A deploy that deals less (one before a game opened, a rollback) turns the rest down.
        const narrow = {variants: ['holdem', 'plo'] as const, boards: 1};
        expect(dealable(tripleT, narrow)).toBe(false);
        expect(dealable(plo3, narrow)).toBe(false);
        const refused = checkConfig(tripleT, narrow);
        expect(refused.ok ? [] : refused.issues.map((i) => `${i.path} ${i.message}`)).toEqual(['variant not-open']);
        expect(dealable(DEFAULT_CONFIG)).toBe(true);
        const plo: GameConfig = {...DEFAULT_CONFIG, variant: 'plo'};
        expect(dealable(plo)).toBe(true);
        expect(checkConfig(plo)).toEqual({ok: true, config: plo});
        expect(checkConfig(DEFAULT_CONFIG)).toEqual({ok: true, config: DEFAULT_CONFIG});
    });

    it('stores the chicken id and opens none of it: a config may name it, no input path takes it and nothing deals it', () => {
        expect(STATE_VERSION).toBe(3);
        expect(VARIANTS).toEqual(['holdem', 'plo', 'triple-t', 'chicken']);
        expect([HOLE_CARDS.chicken, PLAYING_CARDS.chicken]).toEqual([4, 4]);
        const chicken: GameConfig = {...DEFAULT_CONFIG, variant: 'chicken', boards: 3};
        // The stored shape takes the id, on the three boards the game runs...
        expect(GameConfigSchema.safeParse(chicken).success).toBe(true);
        // ...and it is not among the games open here: asked for, it is turned down like any game
        // not open, from the defaults or as a host's change, and a table holding it deals nothing.
        expect(ENABLED.variants).not.toContain('chicken');
        expect(issues(chicken)).toEqual(['variant not-open']);
        expect(issues(mergeConfig({...DEFAULT_CONFIG, variant: 'plo', boards: 3}, {variant: 'chicken'}))).toEqual(['variant not-open']);
        expect(dealable(chicken)).toBe(false);
    });

    it('keeps more than one board for PLO, in the stored shape too', () => {
        expect(GameConfigSchema.safeParse({...DEFAULT_CONFIG, boards: 2}).success).toBe(false);
        expect(issues({...DEFAULT_CONFIG, boards: 2})).toEqual(['boards plo-only']);
        expect(GameConfigSchema.safeParse({...DEFAULT_CONFIG, boards: 4}).success).toBe(false);
        expect(GameConfigSchema.safeParse({...DEFAULT_CONFIG, variant: 'omaha'}).success).toBe(false);
    });

    it('runs chicken on three boards and no fewer, in the stored shape too', () => {
        const on = (boards: 1 | 2 | 3): GameConfig => ({...DEFAULT_CONFIG, variant: 'chicken', boards});
        expect(GameConfigSchema.safeParse(on(3)).success).toBe(true);
        for (const boards of [1, 2] as const) {
            expect(GameConfigSchema.safeParse(on(boards)).success, String(boards)).toBe(false);
            // A count outside a game's range has one stored message, whichever side it is out on.
            expect(issues(on(boards)), String(boards)).toEqual(['boards plo-only']);
        }
        // On three the config is one a state may hold, and still not one any input path takes.
        expect(issues(on(3))).toEqual(['variant not-open']);
        // Four cards at each of nine seats and three boards of five: 51 of a deck's 52.
        expect(cardsNeeded({variant: 'chicken', seats: 9, boards: 3})).toBe(51);
        expect(GameConfigSchema.safeParse({...on(3), seats: 9}).success).toBe(true);
    });

    it('gives a game named with no board count the count it runs: three for chicken, one back at Texas hold\'em', () => {
        const chicken = mergeConfig(DEFAULT_CONFIG, {variant: 'chicken'});
        expect(chicken).toMatchObject({variant: 'chicken', boards: 3});
        expect(GameConfigSchema.safeParse(chicken).success).toBe(true);
        expect(Object.keys(chicken)).toEqual(Object.keys(DEFAULT_CONFIG));
        expect(mergeConfig(chicken, {variant: 'holdem'})).toMatchObject({variant: 'holdem', boards: 1});
        expect(mergeConfig(chicken, {variant: 'triple-t'})).toMatchObject({variant: 'triple-t', boards: 1});
        // Three is inside PLO's range, so PLO keeps them, as it keeps a count picked for it.
        expect(mergeConfig(chicken, {variant: 'plo'})).toMatchObject({variant: 'plo', boards: 3});
        expect(mergeConfig({...DEFAULT_CONFIG, variant: 'plo', boards: 2}, {variant: 'chicken'})).toMatchObject({variant: 'chicken', boards: 3});
        // A patch with no game leaves the boards as they are.
        expect(mergeConfig(chicken, {turnSeconds: 60})).toMatchObject({variant: 'chicken', boards: 3, turnSeconds: 60});
        // A patch that names its own count is laid on as asked, and the check turns it down: the
        // merge never rewrites what a host said.
        const asked = mergeConfig(DEFAULT_CONFIG, {variant: 'chicken', boards: 1});
        expect(asked).toMatchObject({variant: 'chicken', boards: 1});
        expect(issues(asked)).toEqual(['boards plo-only']);
    });

    it('lays a count named alone on as asked and leaves it to the check: Texas hold\'em asked for two boards is refused, never rewritten', () => {
        // The patch names a count and no game. The merge gives a count only to a game named
        // without one; a count a host names is theirs, and the check answers for it.
        const two = mergeConfig(DEFAULT_CONFIG, {boards: 2});
        expect(two).toEqual({...DEFAULT_CONFIG, boards: 2});
        expect(checkConfig(two)).toEqual({ok: false, issues: [{path: 'boards', message: 'plo-only'}]});
        // Three boards as two, and Triple T as Texas hold'em: a one-board game asked for more is
        // never moved back to one.
        expect(checkConfig(mergeConfig(DEFAULT_CONFIG, {boards: 3}))).toEqual({ok: false, issues: [{path: 'boards', message: 'plo-only'}]});
        const tripleT: GameConfig = {...DEFAULT_CONFIG, variant: 'triple-t'};
        expect(checkConfig(mergeConfig(tripleT, {boards: 2}))).toEqual({ok: false, issues: [{path: 'boards', message: 'plo-only'}]});
        // Chicken asked for one board is not moved up to its three either: the stored shape's answer.
        const chicken: GameConfig = {...DEFAULT_CONFIG, variant: 'chicken', boards: 3};
        expect(mergeConfig(chicken, {boards: 1})).toEqual({...chicken, boards: 1});
        expect(checkConfig(mergeConfig(chicken, {boards: 1}))).toEqual({ok: false, issues: [{path: 'boards', message: 'plo-only'}]});
        // And a count PLO runs is taken as asked.
        const plo: GameConfig = {...DEFAULT_CONFIG, variant: 'plo', boards: 3};
        expect(checkConfig(mergeConfig(plo, {boards: 2}))).toEqual({ok: true, config: {...plo, boards: 2}});
    });

    it('leaves a name that is no game for the check to refuse: the merge has no boards to give it, and does not throw', () => {
        // A patch is laid on before it is checked, so the merge meets names no row of the rules
        // table answers for. It gives those no board count; the stored shape refuses the name.
        const plo: GameConfig = {...DEFAULT_CONFIG, variant: 'plo', boards: 3};
        for (const patch of [{variant: 'stud'}, {variant: 'stud', boards: 2}, {variant: 'toString'}, {variant: 7}]) {
            const merged = mergeConfig(plo, patch as never);
            expect(merged.variant, JSON.stringify(patch)).toBe(patch.variant);
            expect(issues(merged).map((line) => line.split(' ')[0]), JSON.stringify(patch)).toEqual(['variant']);
        }
    });

    it('lays the game and board count last, and goes back to one board with a game that names none', () => {
        expect(Object.keys(DEFAULT_CONFIG).slice(-2)).toEqual(['variant', 'boards']);
        const plo: GameConfig = {...DEFAULT_CONFIG, variant: 'plo', boards: 3};
        expect(mergeConfig(plo, {variant: 'holdem'})).toMatchObject({variant: 'holdem', boards: 1});
        expect(mergeConfig(plo, {variant: 'plo'})).toMatchObject({variant: 'plo', boards: 3});
        expect(mergeConfig(plo, {variant: 'triple-t', boards: 2})).toMatchObject({variant: 'triple-t', boards: 2});
        expect(mergeConfig(plo, {turnSeconds: 60})).toMatchObject({variant: 'plo', boards: 3, turnSeconds: 60});
        expect(Object.keys(mergeConfig(DEFAULT_CONFIG, {variant: 'holdem'}))).toEqual(Object.keys(DEFAULT_CONFIG));
    });

    it('has two rebuy policies: off, or on with the host approving', () => {
        expect(REBUY_POLICIES).toEqual(['off', 'approve']);
        expect(DEFAULT_CONFIG.rebuys).toBe('approve');
        expect(GameConfigSchema.safeParse({...DEFAULT_CONFIG, rebuys: 'auto'}).success).toBe(false);
    });
});

describe('the clocks', () => {
    it('gives Triple T\'s throw-away the turn\'s time, never above twenty seconds', () => {
        expect(DISCARD_MAX_SECONDS).toBe(20);
        expect(discardMs({turnSeconds: 15})).toBe(15_000);
        expect(discardMs({turnSeconds: 30})).toBe(20_000);
    });

    it('shows a result for three seconds, plus 1.2 a side pot and one a board past the first', () => {
        expect(revealMs({showdown: false, pots: [1, 2]})).toBe(1500);
        expect(revealMs({showdown: true, pots: [1]})).toBe(3000);
        expect(revealMs({showdown: true, pots: [1, 2, 3], boards: 1})).toBe(5400);
        expect(revealMs({showdown: true, pots: [1, 2], boards: 3})).toBe(3000 + 1200 + 2000);
    });
});

// A result shows a second longer for each board past the first — the boards light in turn — or for
// each part of the pot past the first, whichever is more. In every game dealt so far the parts are
// the boards, so none of those figures move.
describe("a result's showing, by its boards and its pot's parts", () => {
    it('adds a second for each board or part past the first, whichever is more', () => {
        // Three boards paid as one part (the best of any board): the three boards still light in turn.
        expect(revealMs({showdown: true, pots: [1], boards: 3, parts: 1})).toBe(5000);
        expect(revealMs({showdown: true, pots: [1, 2], boards: 3, parts: 1})).toBe(3000 + 1200 + 2000);
        // More parts than boards: a second a part past the first.
        expect(revealMs({showdown: true, pots: [1], boards: 1, parts: 2})).toBe(4000);
        expect(revealMs({showdown: true, pots: [1], parts: 3})).toBe(5000);
        // As many parts as boards: the figure it always was.
        expect(revealMs({showdown: true, pots: [1], boards: 1, parts: 1})).toBe(revealMs({showdown: true, pots: [1]}));
        expect(revealMs({showdown: true, pots: [1, 2, 3], boards: 1, parts: 1})).toBe(revealMs({showdown: true, pots: [1, 2, 3], boards: 1}));
        expect(revealMs({showdown: true, pots: [1, 2], boards: 3, parts: 3})).toBe(revealMs({showdown: true, pots: [1, 2], boards: 3}));
        // A pot nobody contested shows as briefly as ever.
        expect(revealMs({showdown: false, pots: [1], boards: 3, parts: 1})).toBe(1500);
    });
});
