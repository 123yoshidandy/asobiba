import { describe, it, expect } from 'vitest';
import { ART_URLS, SHEETS, SINGLES, SINGLE_BASE, artHtml, cropOf, loadArt, singleOf } from '../public/js/card-art.js';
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

describe('ブースターの札の、1枚ずつの画像', () => {
    const boosters = CARDS.filter(c => /^HV-P/.test(c.no));

    it('出した札の画像だけを1回読み、読めたら絵にする', () => {
        const images = [];
        const root = { style: { setProperty: () => {} }, classList: { add: () => {} } };
        loadArt(root, class { constructor() { images.push(this); } });
        const before = images.length;
        const [first, second] = boosters;
        expect(artHtml(first.code)).not.toContain('ready');
        artHtml(first.code);
        expect(images.slice(before).map(image => image.src)).toEqual([singleOf(first.code).url]);
        images.at(-1).onload();
        expect(artHtml(first.code)).toContain('ready');
        expect(artHtml(second.code)).not.toContain('ready');
    });

    it('ブースターの札は、全部に画像の表がある', () => {
        expect(Object.keys(SINGLES).sort()).toEqual(boosters.map(c => c.no.slice(3)).sort());
        boosters.forEach(({ code, no }) => {
            expect(cropOf(code)).toBeNull();
            const { url, face } = singleOf(code);
            expect(url).toMatch(new RegExp(`^${SINGLE_BASE}/${no.slice(0, 6)}/${no}-(N|R|S)\\.jpg$`));
            expect(face).toBeGreaterThan(0);
            expect(artHtml(code)).not.toMatch(/undefined|NaN/);
        });
    });
});
