import { describe, it, expect } from 'vitest';
import {
    SIZES, SIZE_IDS, KIND_COUNT, KIND_NAMES, COPIES, createGame, generate, findPath, legalPairs, turnsOf, applyCommand, shufflesLeft,
    normalizeSize, normalizeShuffles, normalizeSeed, reshuffle
} from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { boardOf } from './helpers.js';

describe('つなげる線', () => {
    it('まっすぐなら、曲がり0回', () => {
        const board = boardOf([[0, -1, -1, 0]]);
        const path = findPath(board, 0, 3);
        expect(path).toEqual([{ r: 0, c: 0 }, { r: 0, c: 3 }]);
        expect(turnsOf(path)).toBe(0);
    });

    it('間に牌があれば、まっすぐにはつなげない（外側をまわるなら2回曲がる）', () => {
        const board = boardOf([[0, 1, 0]]);
        const path = findPath(board, 0, 2);
        expect(turnsOf(path)).toBe(2);
        expect(path.some(p => p.r === -1 || p.r === 1)).toBe(true);
    });

    it('1回曲がる線', () => {
        const board = boardOf([[0, -1, -1], [-1, 1, -1], [-1, -1, 0]]);
        expect(turnsOf(findPath(board, 0, 8))).toBe(1);
    });

    it('2回曲がる線を引ける。途中の空きを通る', () => {
        const board = boardOf([[0, -1, 2, -1], [-1, -1, -1, -1], [-1, -1, 1, 0]]);
        const path = findPath(board, 0, 11);
        expect(turnsOf(path)).toBe(2);
    });

    it('3回曲がらないと届かないときは、つなげない', () => {
        const board = boardOf([[0, 1, 2], [3, 1, 2], [3, 2, 0]]);
        expect(findPath(board, 0, 8)).toBeNull();
    });

    it('絵柄がちがう・同じマス・空きは、つなげない', () => {
        const board = boardOf([[0, -1, 1, 0]]);
        expect(findPath(board, 0, 2)).toBeNull();
        expect(findPath(board, 0, 0)).toBeNull();
        expect(findPath(board, 0, 1)).toBeNull();
    });

    it('線は、牌のあるマスを通らない', () => {
        const board = boardOf([[0, -1, -1, 0], [1, 1, 1, 1]]);
        const path = findPath(board, 0, 3);
        for (let i = 1; i < path.length; i++) {
            const a = path[i - 1];
            const b = path[i];
            const steps = Math.max(Math.abs(a.r - b.r), Math.abs(a.c - b.c));
            for (let s = 1; s < steps; s++) {
                const r = a.r + Math.sign(b.r - a.r) * s;
                const c = a.c + Math.sign(b.c - a.c) * s;
                const inside = r >= 0 && r < board.rows && c >= 0 && c < board.cols;
                if (inside) expect(board.tiles[r * board.cols + c]).toBe(-1);
            }
        }
    });
});

describe('問題の作り方', () => {
    it('盤の大きさごとに、牌の数と絵柄の数が決まっている', () => {
        for (const id of SIZE_IDS) {
            const { cols, rows, kinds } = SIZES[id];
            expect(cols * rows).toBe(kinds * COPIES);
            const { tiles } = generate(7, id);
            expect(tiles).toHaveLength(cols * rows);
            const counts = new Map();
            tiles.forEach(kind => counts.set(kind, (counts.get(kind) ?? 0) + 1));
            expect(counts.size).toBe(kinds);
            for (const [kind, n] of counts) {
                expect(kind).toBeGreaterThanOrEqual(0);
                expect(kind).toBeLessThan(KIND_COUNT);
                expect(n).toBe(COPIES);
            }
        }
    });

    it('絵柄は36種類で、名前がある', () => {
        expect(KIND_COUNT).toBe(36);
        expect(KIND_NAMES).toHaveLength(36);
        expect(new Set(KIND_NAMES).size).toBe(36);
    });

    it('同じシードからは、同じ問題になる。シードがちがえば、ちがう問題になる', () => {
        expect(generate(5, 'medium').tiles).toEqual(generate(5, 'medium').tiles);
        expect(generate(5, 'medium').tiles).not.toEqual(generate(6, 'medium').tiles);
    });

    it('必ず消し切れる：作ったときの消す順で、上がりまで消せる', () => {
        for (const id of SIZE_IDS) {
            for (let seed = 1; seed <= 25; seed++) {
                const game = createGame({ seed, size: id });
                const { solution } = generate(seed, id);
                for (const [a, b] of solution) expect(applyCommand(game, { type: 'remove', a, b }).ok).toBe(true);
                expect(game.won).toBe(true);
                expect(game.remaining).toBe(0);
            }
        }
    });

    it('始めの局面に、消せるペアがある', () => {
        for (let seed = 1; seed <= 30; seed++) expect(legalPairs(createGame({ seed, size: 'large' })).length).toBeGreaterThan(0);
    });
});

describe('消す・並べ替える', () => {
    const firstPair = (game) => legalPairs(game)[0];

    it('つなげられる2枚を消せる。消した牌は空きになる', () => {
        const game = createGame({ seed: 3 });
        const { a, b } = firstPair(game);
        const result = applyCommand(game, { type: 'remove', a, b });
        expect(result.ok).toBe(true);
        expect(result.events[0]).toMatchObject({ type: 'remove', a, b });
        expect(game.tiles[a]).toBe(-1);
        expect(game.tiles[b]).toBe(-1);
        expect(game.remaining).toBe(SIZES.medium.cols * SIZES.medium.rows - 2);
        expect(game.commands).toHaveLength(1);
    });

    it('消せないものは、局面を変えずに断る', () => {
        const game = createGame({ seed: 3 });
        const before = JSON.stringify(game);
        // 絵柄のちがう2枚
        const a = game.tiles.findIndex(kind => kind >= 0);
        const b = game.tiles.findIndex(kind => kind >= 0 && kind !== game.tiles[a]);
        expect(applyCommand(game, { type: 'remove', a, b }).ok).toBe(false);
        expect(applyCommand(game, { type: 'remove', a: -1, b: 2 }).ok).toBe(false);
        expect(applyCommand(game, { type: 'remove', a, b: a }).ok).toBe(false);
        expect(applyCommand(game, { type: 'jump' }).ok).toBe(false);
        expect(JSON.stringify(game)).toBe(before);
    });

    it('全部消すと上がり。上がったあとは操作を受けない', () => {
        const game = createGame({ seed: 4, size: 'small' });
        for (const [a, b] of generate(4, 'small').solution) applyCommand(game, { type: 'remove', a, b });
        expect(game.won).toBe(true);
        expect(applyCommand(game, { type: 'shuffle' }).ok).toBe(false);
    });

    it('並べ替えは、回数まで。並べ替えたあとも、残りの牌の絵柄の数は変わらず、必ず消し切れる', () => {
        const game = createGame({ seed: 9, size: 'medium', maxShuffles: 2 });
        for (let i = 0; i < 10; i++) {
            const { a, b } = firstPair(game);
            applyCommand(game, { type: 'remove', a, b });
        }
        const counts = (tiles) => [...tiles.filter(k => k >= 0).reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map())].sort((x, y) => x[0] - y[0]);
        const before = counts(game.tiles);
        const empties = game.tiles.map(k => k < 0);
        expect(applyCommand(game, { type: 'shuffle' }).ok).toBe(true);
        expect(game.shuffles).toBe(1);
        expect(shufflesLeft(game)).toBe(1);
        expect(counts(game.tiles)).toEqual(before);
        expect(game.tiles.map(k => k < 0)).toEqual(empties);
        expect(applyCommand(game, { type: 'shuffle' }).ok).toBe(true);
        expect(applyCommand(game, { type: 'shuffle' }).ok).toBe(false);
        expect(shufflesLeft(game)).toBe(0);
    });

    it('並べ替えたあとの盤は、並べ替えなしで必ず消し切れる', () => {
        for (let seed = 1; seed <= 20; seed++) {
            const board = createGame({ seed, size: 'large' });
            for (let i = 0; i < 15; i++) {
                const { a, b } = firstPair(board);
                applyCommand(board, { type: 'remove', a, b });
            }
            const game = { ...board, tiles: reshuffle(board, seed) };
            expect(solve(game).status).toBe('solved');
        }
    });
});

describe('設定の読み取り', () => {
    it('知らない値は、既定に直す', () => {
        expect(normalizeSize('large')).toBe('large');
        expect(normalizeSize('huge')).toBe('medium');
        expect(normalizeShuffles(5)).toBe(5);
        expect(normalizeShuffles(7)).toBe(3);
        expect(normalizeSeed('12')).toBe(12);
        expect(normalizeSeed('-1')).toBeNull();
        expect(normalizeSeed('abc')).toBeNull();
        expect(normalizeSeed(2 ** 32)).toBeNull();
    });
});
