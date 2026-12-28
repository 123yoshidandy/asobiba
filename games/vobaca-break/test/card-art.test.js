import { describe, it, expect } from 'vitest';
import { ART_URLS, SHEETS, artHtml, cropOf, loadArt } from '../public/js/card-art.js';
import { CARDS } from '../public/js/cards.js';
import { K, N } from './helpers.js';

describe('カードの絵の切り出し', () => {
    it('番号ごとの位置は、並べた画像の中で重ならず、キラ版の枠は使わない', () => {
        const at = (code) => [cropOf(code).x, cropOf(code).y];
        expect([at(K(1)), at(K(2)), at(K(5)), at(K(6)), at(K(12))]).toEqual([[34, 182], [364, 182], [1024, 182], [34, 432], [1024, 432]]);
        expect(at(N(1))).toEqual(at(K(1)));
        expect(cropOf(N(1)).team).toBe('nekoma');
        const drawn = CARDS.filter(c => cropOf(c.code));
        const slots = drawn.map(c => `${cropOf(c.code).team} ${at(c.code)}`);
        expect(new Set(slots).size).toBe(drawn.length);
        drawn.forEach(({ code }) => {
            const { x, y, sheet } = cropOf(code);
            expect(x + sheet.cardWidth).toBeLessThanOrEqual(sheet.width);
            expect(y + sheet.cardHeight).toBeLessThanOrEqual(sheet.height);
            expect(artHtml(code)).not.toMatch(/undefined|NaN/);
        });
    });

    it('並べた画像の表は、顔の高さが札の数だけある', () => {
        Object.values(SHEETS).forEach(sheet => expect(sheet.faces).toHaveLength(sheet.slots.length));
    });

    it('読めた学校の札だけを、絵に切り替える', () => {
        const run = (fails) => {
            const classes = [];
            const loaded = [];
            const root = { style: { setProperty: (name) => loaded.push(name) }, classList: { add: (name) => classes.push(name) } };
            const images = [];
            loadArt(root, class { constructor() { images.push(this); } });
            images.filter(image => !fails.includes(image.src)).forEach(image => image.onload());
            return { classes, loaded };
        };
        const failed = run([ART_URLS.nekoma]);
        expect(failed.classes).toEqual(['art-on']);
        expect(failed.loaded).toContain('--art-karasuno');
        expect(failed.loaded).not.toContain('--art-nekoma');
        expect(artHtml(K(1))).toContain('ready');
        expect(artHtml(N(1))).not.toContain('ready');
        expect(run(Object.values(ART_URLS)).classes).toEqual([]);
    });
});
