import { describe, it, expect } from 'vitest';
import { POINTS, topology, startBoard, gooseMoves, foxMoves, applyMove, undoMove, foxCanMove, foxRegion, countGeese, isPoint, cellOf, normalizeVariant, normalizeGeese, sideOfSeat, FOX_SIDE, GEESE_SIDE } from '../public/js/rules.js';
import { boardOf, sq } from './helpers.js';

describe('盤', () => {
    it('十字の33点', () => {
        expect(POINTS).toHaveLength(33);
        expect(isPoint(cellOf(0, 0))).toBe(false);
        expect(isPoint(cellOf(0, 2))).toBe(true);
        expect(isPoint(cellOf(3, 0))).toBe(true);
        expect(isPoint(cellOf(6, 6))).toBe(false);
    });

    it('線の数：縦横だけなら 52、斜めの線ありは、(行+列) が偶数の点どうしの斜めが加わる', () => {
        expect(topology('ortho').edges).toHaveLength(52);
        const diag = topology('diag');
        expect(diag.edges.length).toBeGreaterThan(52);
        // 斜めの線は、偶数の点どうしだけ
        diag.edges.filter(([a, b]) => Math.abs(a - b) !== 1 && Math.abs(a - b) !== 7).forEach(([a, b]) => {
            expect((Math.floor(a / 7) + (a % 7)) % 2).toBe(0);
            expect((Math.floor(b / 7) + (b % 7)) % 2).toBe(0);
        });
        // 線は対称
        diag.steps.forEach((list, a) => list.forEach(({ to }) => expect(diag.steps[to].some(s => s.to === a)).toBe(true)));
    });

    it('設定の読み替え', () => {
        expect(normalizeVariant('x')).toBe('ortho');
        expect(normalizeVariant('diag')).toBe('diag');
        expect([normalizeGeese(13), normalizeGeese('17'), normalizeGeese(9), normalizeGeese(undefined)]).toEqual([13, 17, 15, 15]);
        expect(sideOfSeat(0, 0)).toBe(FOX_SIDE);
        expect(sideOfSeat(0, 1)).toBe(GEESE_SIDE);
    });

    it('始めの並び：13・15・17羽で、きつねは真ん中', () => {
        [13, 15, 17].forEach(n => {
            const b = startBoard(n);
            expect(countGeese(b)).toBe(n);
            expect(b[sq([3, 3])]).toBe(2);
            expect(b.every((v, i) => v === 0 || isPoint(i))).toBe(true);
        });
    });
});

describe('がちょうの動き', () => {
    it('前（上）と横へだけ。後ろへは戻れない', () => {
        const board = boardOf([[4, 3]], [0, 3]);
        const to = gooseMoves(board, 'ortho').map(m => m.to).sort((a, b) => a - b);
        expect(to).toEqual([sq([3, 3]), sq([4, 2]), sq([4, 4])]);
        expect(gooseMoves(board, 'ortho').find(m => m.to === sq([3, 3])).fwd).toBe(true);
        expect(gooseMoves(board, 'ortho').find(m => m.to === sq([4, 2])).fwd).toBe(false);
    });

    it('斜めの盤では、斜め前にも動ける（偶数の点から）', () => {
        const board = boardOf([[4, 4]], [0, 3]);
        const to = gooseMoves(board, 'diag').map(m => m.to);
        expect(to).toContain(sq([3, 3]));
        expect(to).toContain(sq([3, 5]));
        expect(gooseMoves(boardOf([[4, 3]], [0, 3]), 'diag').map(m => m.to)).not.toContain(sq([3, 2]));
    });

    it('点の外・駒のいる点には動けない', () => {
        const board = boardOf([[1, 2], [1, 3]], [3, 3]);
        const to = gooseMoves(board, 'ortho').filter(m => m.from === sq([1, 2])).map(m => m.to);
        // (1,2) の上は (0,2)。左は点の外。右は仲間
        expect(to).toEqual([sq([0, 2])]);
    });
});

describe('きつねの動き', () => {
    it('どの向きにも1歩。駒のいる点には入れない', () => {
        const board = boardOf([[3, 4]], [3, 3]);
        const steps = foxMoves(board, 'ortho').filter(m => !m.caps.length).map(m => m.to).sort((a, b) => a - b);
        expect(steps).toEqual([sq([2, 3]), sq([3, 2]), sq([4, 3])]);
    });

    it('隣のがちょうを飛び越して取る。向こうが埋まっていれば飛べない', () => {
        const open = boardOf([[3, 4]], [3, 3]);
        const jump = foxMoves(open, 'ortho').find(m => m.caps.length);
        expect(jump).toMatchObject({ from: sq([3, 3]), to: sq([3, 5]), caps: [sq([3, 4])] });
        const blocked = boardOf([[3, 4], [3, 5]], [3, 3]);
        expect(foxMoves(blocked, 'ortho').some(m => m.caps.length)).toBe(false);
        // 盤の端の向こうへも飛べない
        expect(foxMoves(boardOf([[3, 6]], [3, 5]), 'ortho').some(m => m.caps.length)).toBe(false);
    });

    it('続けて飛べる（途中で止まる手も、手に入っている）。取った駒は2度飛ばない', () => {
        const board = boardOf([[3, 1], [3, 3]], [3, 0]);
        const moves = foxMoves(board, 'ortho');
        expect(moves.filter(m => m.caps.length).map(m => m.path)).toEqual([[sq([3, 0]), sq([3, 2])], [sq([3, 0]), sq([3, 2]), sq([3, 4])]]);
        expect(moves.find(m => m.caps.length === 2).caps).toEqual([sq([3, 1]), sq([3, 3])]);
    });

    it('輪になって元の点に戻る連続も、盤を変えずに調べられ、反映・取り消しで元に戻る', () => {
        const board = boardOf([[2, 3], [3, 4], [4, 3], [3, 2]], [2, 2]);
        const before = [...board];
        const loop = foxMoves(board, 'ortho').find(m => m.caps.length === 4);
        expect(loop.to).toBe(loop.from);
        expect(board).toEqual(before);
        const piece = applyMove(board, loop);
        expect(countGeese(board)).toBe(0);
        expect(board[sq([2, 2])]).toBe(2);
        undoMove(board, loop, piece);
        expect(board).toEqual(before);
    });

    it('斜めの盤では斜めにも飛べる。縦横だけの盤では飛べない', () => {
        const board = boardOf([[3, 3]], [2, 2]);
        expect(foxMoves(board, 'diag').some(m => m.caps.length)).toBe(true);
        expect(foxMoves(board, 'ortho').some(m => m.caps.length)).toBe(false);
    });

    it('同じ点に着いて同じ駒を取る手は、unique でまとめる', () => {
        const board = boardOf([[2, 3], [3, 4], [4, 3], [3, 2]], [2, 2]);
        const all = foxMoves(board, 'ortho');
        const uniq = foxMoves(board, 'ortho', sq([2, 2]), true);
        expect(uniq.length).toBeLessThan(all.length);
    });
});

describe('動けない・広がり', () => {
    it('隣がすべてふさがれて飛び越せないと動けない', () => {
        expect(foxCanMove(boardOf([[6, 2], [6, 4], [5, 3], [4, 3]], [6, 3]), 'ortho')).toBe(false);
        expect(foxCanMove(boardOf([[6, 2], [6, 4], [5, 3]], [6, 3]), 'ortho')).toBe(true);
    });

    it('広がり：きつねが空き点をたどって行ける数', () => {
        expect(foxRegion(boardOf([[6, 2], [6, 4], [5, 3], [4, 3]], [6, 3]), 'ortho')).toBe(0);
        expect(foxRegion(startBoard(13), 'ortho')).toBeGreaterThan(0);
    });
});
