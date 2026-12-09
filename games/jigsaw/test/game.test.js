import { describe, it, expect } from 'vitest';
import {
    createGame, applyCommand, trayPieces, neighborsOf, slotCenter, nearSlot, rowColOf, isEdgePiece,
    normalizeCount, normalizePicture, normalizeSeed, pictureOfSeed, COUNTS, SIZES, PICTURE_COUNT, SNAP
} from '../public/js/game.js';
import { PIC_W, PIC_H } from '../public/js/shape.js';

describe('ジグソーパズルのルール', () => {
    it('ピース数ごとの並びは、絵（4:3）をほぼ正方形のピースに分ける', () => {
        expect(COUNTS).toEqual([12, 24, 48, 96]);
        for (const n of COUNTS) {
            const { cols, rows } = SIZES[n];
            expect(cols * rows).toBe(n);
            const ratio = (PIC_W / cols) / (PIC_H / rows);
            expect(ratio).toBeGreaterThan(0.85);
            expect(ratio).toBeLessThanOrEqual(1);
        }
        expect(PIC_W / SIZES[12].cols).toBe(PIC_H / SIZES[12].rows);
        expect(PIC_W / SIZES[48].cols).toBe(PIC_H / SIZES[48].rows);
    });

    it('始めの局面：全部トレイにあり、並びはシードで決まる', () => {
        const game = createGame({ seed: 7, count: 24 });
        expect(game.remaining).toBe(24);
        expect(game.placed.every(p => !p)).toBe(true);
        expect([...game.order].sort((a, b) => a - b)).toEqual(Array.from({ length: 24 }, (_, i) => i));
        expect(createGame({ seed: 7, count: 24 }).order).toEqual(game.order);
        expect(createGame({ seed: 8, count: 24 }).order).not.toEqual(game.order);
        expect(trayPieces(game)).toEqual(game.order);
    });

    it('絵はシードで決まり（おまかせ）、指定もできる', () => {
        expect(createGame({ seed: 3, count: 12 }).picture).toBe(pictureOfSeed(3));
        expect(createGame({ seed: 3, count: 12, picture: 4 }).picture).toBe(4);
        for (let seed = 0; seed < 200; seed++) expect(pictureOfSeed(seed)).toBeLessThan(PICTURE_COUNT);
        const seen = new Set(Array.from({ length: 200 }, (_, seed) => pictureOfSeed(seed)));
        expect(seen.size).toBe(PICTURE_COUNT);
    });

    it('ピースをはめる：1枚ずつ、全部はまったら上がり', () => {
        const game = createGame({ seed: 1, count: 12 });
        let last;
        for (const piece of game.order) {
            last = applyCommand(game, { type: 'place', piece });
            expect(last.ok).toBe(true);
        }
        expect(game.won).toBe(true);
        expect(game.remaining).toBe(0);
        expect(last.events.some(e => e.type === 'win')).toBe(true);
        expect(applyCommand(game, { type: 'place', piece: 0 }).ok).toBe(false);
    });

    it('同じピースを2回はめられない・範囲外・知らない操作は断る', () => {
        const game = createGame({ seed: 1, count: 12 });
        expect(applyCommand(game, { type: 'place', piece: 3 }).ok).toBe(true);
        expect(applyCommand(game, { type: 'place', piece: 3 }).ok).toBe(false);
        expect(applyCommand(game, { type: 'place', piece: 12 }).ok).toBe(false);
        expect(applyCommand(game, { type: 'place', piece: -1 }).ok).toBe(false);
        expect(applyCommand(game, { type: 'place', piece: 1.5 }).ok).toBe(false);
        expect(applyCommand(game, { type: 'move' }).ok).toBe(false);
        expect(game.commands).toEqual([{ type: 'place', piece: 3 }]);
    });

    it('隣のピースと、つながったことを知らせる', () => {
        const game = createGame({ seed: 1, count: 12 }); // 4×3
        expect(neighborsOf(game, 0).sort()).toEqual([1, 4]);
        expect(neighborsOf(game, 5).sort()).toEqual([1, 4, 6, 9]);
        expect(applyCommand(game, { type: 'place', piece: 5 }).events[0].joined).toEqual([]);
        expect(applyCommand(game, { type: 'place', piece: 6 }).events[0].joined).toEqual([5]);
        expect(applyCommand(game, { type: 'place', piece: 1 }).events[0].joined).toEqual([5]);
        expect(applyCommand(game, { type: 'place', piece: 9 }).events[0].joined).toEqual([5]);
    });

    it('場所の近さ：正しい場所の中心から、ピースの1辺の SNAP 倍まで', () => {
        const game = createGame({ seed: 1, count: 24 }); // 6×4。横 400/6・縦 300/4。近さは短い方（横）で測る
        const cell = PIC_W / 6;
        const { x, y } = slotCenter(game, 8);
        expect(rowColOf(game, 8)).toEqual({ r: 1, c: 2 });
        expect(x).toBeCloseTo(2.5 * cell, 6);
        expect(y).toBeCloseTo(1.5 * (PIC_H / 4), 6);
        expect(nearSlot(game, 8, x, y)).toBe(true);
        expect(nearSlot(game, 8, x + cell * SNAP * 0.99, y)).toBe(true);
        expect(nearSlot(game, 8, x + cell * SNAP * 1.01, y)).toBe(false);
        expect(nearSlot(game, 8, x + cell, y)).toBe(false);
        expect(nearSlot(game, 9, x, y)).toBe(false);
    });

    it('縁のピース', () => {
        const game = createGame({ seed: 1, count: 12 });
        expect([0, 1, 2, 3, 4, 7, 8, 9, 10, 11].every(p => isEdgePiece(game, p))).toBe(true);
        expect(isEdgePiece(game, 5)).toBe(false);
        expect(isEdgePiece(game, 6)).toBe(false);
    });

    it('設定の読み替え：知らない値は既定に直す', () => {
        expect(normalizeCount(48)).toBe(48);
        expect(normalizeCount('96')).toBe(96);
        expect(normalizeCount(30)).toBe(24);
        expect(normalizeCount(undefined)).toBe(24);
        expect(normalizePicture(9)).toBe(9);
        expect(normalizePicture('3')).toBe(3);
        expect(normalizePicture(10)).toBeNull();
        expect(normalizePicture(null)).toBeNull();
        expect(normalizePicture('random')).toBeNull();
        expect(normalizeSeed(5)).toBe(5);
        expect(normalizeSeed(-1)).toBeNull();
        expect(normalizeSeed('x')).toBeNull();
    });
});
