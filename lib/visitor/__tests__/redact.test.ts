import {describe, expect, it} from 'vitest';
import {toSessionRow, toSessionView} from '@/lib/agent-world/views';
import type {LiveView, RunView} from '@/lib/agent-world/types';
import {SAMPLE_SYMBOLS, SAMPLE_WATCHLIST} from '@/lib/visitor/sample';
import {searchVisitorStocks, viewsFor, visitorLive, visitorMayOpenStock, visitorStrategies} from '@/lib/visitor/redact';
import {VISITOR_ID} from '@/lib/visitor/visitor';

const stored = {
    sessionId: 's1', status: 'approved', note: 'PRIVATE note', decision: {decision: 'approved', by: 'owner@example.com', at: 5},
    service: {outcome: 'ok', message: 'PRIVATE host refused'}, limits: [{provider: 'x', status: 429, message: 'PRIVATE limit', at: 1}],
    paperclip: {issueId: 'PRIVATE-1', identifier: 'PRIVATE-2', url: 'https://private.example', note: 'PRIVATE', mirrored: true},
};
const run = {
    symbol: 'AAPL', reports: {'market-analyst': 'The report stays.'}, failure: {reason: 'error', message: 'PRIVATE trace'},
    toolResults: [{vendor: 'v', attempts: [{vendor: 'v', ok: false, error: 'PRIVATE key'}]}],
} as unknown as RunView;

describe('what a visitor is not sent', () => {
    it('names no one: whoever decided a session is "owner" for every reader, at the source', () => {
        const view = toSessionView(stored);
        expect(view.decision).toEqual({decision: 'approved', by: 'owner', at: 5});
        expect(toSessionRow(view).decision?.by).toBe('owner');
        expect(toSessionView({...stored, decision: {decision: 'approved', by: 'auto', at: 5}}).decision?.by).toBe('auto');
        expect(toSessionView({...stored, decision: {decision: 'lapsed', by: null, at: 5}}).decision?.by).toBeNull();
        expect(JSON.stringify(view)).not.toContain('@');
    });

    it('drops the private services\' words from a session and keeps the agents\'', () => {
        const live: LiveView = {version: 1, seq: 1, serverNow: 1, partial: false, session: toSessionView(stored), runs: [run]};
        const text = JSON.stringify(visitorLive(live));
        expect(text).not.toMatch(/PRIVATE|private\.example/);
        expect(text).toContain('The report stays.');
        expect(visitorLive({unchanged: true, version: 1, seq: 1, serverNow: 1, sessionId: 's1'})).toEqual({unchanged: true, version: 1, seq: 1, serverNow: 1, sessionId: 's1'});
        expect(visitorLive({...live, session: null, runs: []}).session).toBeNull();
    });

    it('leaves the operator views out of a visitor\'s tabs, and in everyone else\'s', () => {
        expect(viewsFor(['narratives', 'navigator', 'system'], VISITOR_ID)).toEqual(['narratives', 'navigator']);
        expect(viewsFor(['floor', 'company', 'data'], VISITOR_ID)).toEqual(['floor']);
        expect(viewsFor(['floor', 'company', 'data'], 'u1')).toEqual(['floor', 'company', 'data']);
    });

    it('keeps the strategies\' dates and drops the job\'s messages', () => {
        const status = {job: {} as never, latestBarDate: '2026-12-18', started: true, launchDate: '2026-01-02', lastRunDate: '2026-12-18', errors: [{strategyId: 'x', message: 'PRIVATE'}]};
        expect(visitorStrategies(status)).toEqual({...status, job: null, errors: []});
    });

    it('searches the popular stocks by ticker or name, as plain text', () => {
        expect(searchVisitorStocks('aap').map((s) => s.symbol)).toContain('AAPL');
        expect(searchVisitorStocks('micro').map((s) => s.symbol)).toContain('MSFT');
        expect(searchVisitorStocks('.*')).toEqual([]);
        for (const stock of searchVisitorStocks('a')) expect(visitorMayOpenStock(stock.symbol), stock.symbol).toBe(true);
    });

    it('opens the stocks the app follows and no other symbol', () => {
        for (const symbol of [...SAMPLE_SYMBOLS, ...SAMPLE_WATCHLIST.map((w) => w.symbol), 'aapl']) expect(visitorMayOpenStock(symbol), symbol).toBe(true);
        for (const symbol of ['', 'ZZZZ', 'AAPL1', '../x', 'A'.repeat(500)]) expect(visitorMayOpenStock(symbol)).toBe(false);
    });
});
