import { describe, it, expect } from 'vitest';
import { ART_URLS, SHEET, artHtml, cropOf, loadArt } from '../public/js/card-art.js';
import { CARDS } from '../public/js/cards.js';
import { K, N } from './helpers.js';

describe('カードの絵の切り出し', () => {
    it('番号ごとの位置は、並べた画像の中で重ならず、キラ版の枠は使わない', () => {
        const at = (code) => [cropOf(code).x, cropOf(code).y];
        expect([at(K(1)), at(K(2)), at(K(5)), at(K(6)), at(K(12))]).toEqual([[34, 182], [364, 182], [1024, 182], [34, 432], [1024, 432]]);
        expect(at(N(1))).toEqual(at(K(1)));
        expect(cropOf(N(1)).team).toBe('nekoma');
        const slots = CARDS.map(c => `${c.team} ${at(c.code)}`);
        expect(new Set(slots).size).toBe(CARDS.length);
        CARDS.forEach(({ code }) => {
            expect(cropOf(code).x + SHEET.cardWidth).toBeLessThanOrEqual(SHEET.width);
            expect(artHtml(code)).not.toMatch(/undefined|NaN/);
        });
    });

    it('両方の画像が読めたときだけ、絵に切り替える', () => {
        const run = (fails) => {
            const classes = [];
            const root = { style: { setProperty: () => {} }, classList: { add: (name) => classes.push(name) } };
            const images = [];
            loadArt(root, class { constructor() { images.push(this); } });
            images.filter(image => !fails.includes(image.src)).forEach(image => image.onload());
            return classes;
        };
        expect(run([])).toEqual(['art-on']);
        expect(run([ART_URLS.nekoma])).toEqual([]);
    });
});
