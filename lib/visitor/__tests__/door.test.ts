import {describe, expect, it} from 'vitest';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {LANDING_INSIDE} from '@/lib/learn/copy/landing';
import {TOUR} from '@/lib/learn/copy/look';
import {lookHref, lookTarget} from '@/lib/visitor/door';

describe('/look?to=', () => {
    it('opens a page of the app, and Home for anything else', () => {
        expect(lookTarget('/strategies')).toBe('/strategies');
        expect(lookTarget('/agent-world/office')).toBe('/agent-world/office');
        for (const to of [null, undefined, '', '/nowhere', '//evil.example', 'https://evil.example', '/strategies/../x', '/\\evil.example', '/strategies?x=1', '/look/leave', '/api/chat']) {
            expect(lookTarget(to), String(to)).toBe('/');
        }
    });

    it('is what every card on the front page and every stop of the tour points at', () => {
        for (const {href} of [...LANDING_INSIDE.lead, ...LANDING_INSIDE.cards, ...TOUR]) {
            expect(lookTarget(href), href).toBe(href);
            expect(lookHref(href)).toBe(`/look?to=${href}`);
        }
        expect(lookHref()).toBe('/look');
        expect(lookHref('https://evil.example')).toBe('/look');
    });

    it('has a picture for each card', () => {
        for (const {image} of [...LANDING_INSIDE.lead, ...LANDING_INSIDE.cards]) {
            expect(existsSync(fileURLToPath(new URL(`../../../public${image}`, import.meta.url))), image).toBe(true);
        }
    });
});
