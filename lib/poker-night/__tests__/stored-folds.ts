// Hands on two and three boards won without a showdown, as tables stored them at state version 2
// (fixtures/state-v2-corpus.json and fixtures/summary-v2.json, written by the engine as it was): the
// last player in takes the pot whatever the boards, so the engine writes ONE pot of ONE part beside
// the boards' two or three runs. Read here as a table reads them today — a state through
// migrateState, a history row through migrateSummary — for the tests of everything that reads such
// a pot: it is the whole pot and no board's.

import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {migrateState, migrateSummary} from '@/lib/poker-night/migrate';
import type {HandSummary, TableState} from '@/lib/poker-night/types';

const read = <T>(name: string): T => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8')) as T;

// The corpus's three: folded before the flop on three boards (no card out), on the flop on two, on
// the river on three.
export const FOLD_KINDS = ['plo-3-folded-preflop', 'plo-2-folded-flop', 'plo-3-folded-river'] as const;

export const storedFolds = (): {kind: string; state: TableState}[] => {
    const {states} = read<{states: {kind: string; state: unknown}[]}>('state-v2-corpus.json');
    return FOLD_KINDS.map((kind) => {
        const state = migrateState(states.find((row) => row.kind === kind)?.state);
        if (!state) throw new Error(`no state of kind ${kind} reads`);
        return {kind, state};
    });
};

// The history rows' two, the fifth and sixth of the file: three boards, folded before the flop and
// on the river.
export const storedFoldRows = (): HandSummary[] => {
    const rows = read<unknown[]>('summary-v2.json');
    return [4, 5].map((at) => {
        const row = migrateSummary(rows[at]);
        if (!row) throw new Error(`history row ${at + 1} does not read`);
        return row;
    });
};
