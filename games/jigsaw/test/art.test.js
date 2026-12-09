import { describe, it, expect } from 'vitest';
import { PICTURES, pictureMarkup, pictureThumb, miniPuzzle, miniPiece, symbolsMarkup, pieceSvg } from '../public/js/art.js';
import { createGame, cutOf, PICTURE_COUNT } from '../public/js/game.js';

describe('絵', () => {
    it('絵は PICTURE_COUNT 枚（8〜10枚）で、すべて SVG の図形だけで描く（画像ファイルは使わない）', () => {
        expect(PICTURES).toHaveLength(PICTURE_COUNT);
        expect(PICTURE_COUNT).toBeGreaterThanOrEqual(8);
        expect(PICTURE_COUNT).toBeLessThanOrEqual(10);
        for (let i = 0; i < PICTURE_COUNT; i++) {
            const svg = pictureMarkup(i, 'p-');
            expect(svg.length).toBeGreaterThan(2000);
            expect(svg).not.toMatch(/<image|href="(?!#)|data:|\.(png|jpg|jpeg|gif|webp)/);
            expect(svg).not.toMatch(/NaN|undefined|Infinity/);
            expect(PICTURES[i].name).toBeTruthy();
        }
        expect(new Set(PICTURES.map(p => p.name)).size).toBe(PICTURE_COUNT);
    });

    it('絵は毎回同じ（乱数はシード付き）', () => {
        for (let i = 0; i < PICTURE_COUNT; i++) expect(pictureMarkup(i, 'a-')).toBe(pictureMarkup(i, 'a-'));
    });

    it('絵の中の id は、prefix で始まる（同じ画面に何枚あっても重ならない）', () => {
        for (let i = 0; i < PICTURE_COUNT; i++) {
            const svg = pictureMarkup(i, 'q9-');
            for (const [, id] of svg.matchAll(/ id="([^"]+)"/g)) expect(id.startsWith('q9-')).toBe(true);
            for (const [, ref] of svg.matchAll(/url\(#([^)]+)\)/g)) expect(ref.startsWith('q9-')).toBe(true);
        }
    });

    it('素材・ピース・見本の svg が作れる', () => {
        const game = createGame({ seed: 2, count: 12, picture: 3 });
        const cut = cutOf(game);
        const symbols = symbolsMarkup(game.picture, cut);
        expect(symbols).toContain('id="picture"');
        for (let i = 0; i < 12; i++) {
            expect(symbols).toContain(`id="cp-${i}"`);
            expect(pieceSvg(cut, i)).toContain(`url(#cp-${i})`);
        }
        expect(pictureThumb(0)).toContain('<svg');
        expect(miniPuzzle({ picture: 1, cols: 4, rows: 3, prefix: 'm-' })).toContain('<svg');
        expect(miniPiece({ picture: 1, cols: 4, rows: 3, piece: 5, prefix: 'mp-' })).toContain('<svg');
    });
});
