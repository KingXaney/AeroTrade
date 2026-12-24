import {describe, expect, it} from 'vitest';
import {findBanned} from '@/lib/learn/banned';
import {LOOK_COPY, OWNER_ONLY, SAMPLE_INDEX_ACCOUNT, SAMPLE_NOTES, SIGN_IN_NEEDED, TOUR} from '@/lib/learn/copy/look';

const all = [...Object.values(LOOK_COPY), ...Object.values(SAMPLE_NOTES), SAMPLE_INDEX_ACCOUNT, SIGN_IN_NEEDED, OWNER_ONLY, ...TOUR.flatMap((stop) => [stop.title, stop.body])];

describe('a visitor\'s sentences', () => {
    it('never advise', () => {
        for (const text of all) expect(findBanned(text, 'copy'), text).toEqual([]);
    });

    // The owner's wording (2026-12-20): the button says "Take a look", and nothing calls this a demo.
    it('call it taking a look, never a demo', () => {
        expect(LOOK_COPY.button).toBe('Take a look');
        for (const text of all) expect(text, text).not.toMatch(/\bdemo\b/i);
    });

    it('say that the account is a sample and that nothing is saved', () => {
        expect(LOOK_COPY.barBody).toMatch(/sample account/);
        expect(LOOK_COPY.barBody).toMatch(/Nothing you press here is saved/);
    });
});
