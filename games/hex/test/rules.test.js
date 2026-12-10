import { describe, it, expect } from 'vitest';
import { SIZE, CELLS, RED, BLUE, NEIGHBORS, BRIDGES, winPath, isConnected, winnerColor, legalMoves, countStones, colorToMove, coordName, cellOf, emptyBoard, onStartEdge, onGoalEdge } from '../public/js/rules.js';
import { distance, evaluate, WIN } from '../public/js/engine.js';
import { createRandom } from '../public/js/random.js';
import { boardOf, sq } from './helpers.js';

describe('六角形の隣', () => {
    it('中のマスは6つ、辺は4つか3つ、角は2つか3つ', () => {
        expect(NEIGHBORS[cellOf(5, 5)]).toHaveLength(6);
        expect(NEIGHBORS[cellOf(0, 5)]).toHaveLength(4);
        expect(NEIGHBORS[cellOf(5, 0)]).toHaveLength(4);
        expect(NEIGHBORS[cellOf(0, 0)]).toHaveLength(2);
        expect(NEIGHBORS[cellOf(10, 10)]).toHaveLength(2);
        expect(NEIGHBORS[cellOf(0, 10)]).toHaveLength(3);
        expect(NEIGHBORS[cellOf(10, 0)]).toHaveLength(3);
    });

    it('隣は菱形の並びの6方向：横・上と下の2つずつ（右上と左下は斜めに続く）', () => {
        expect([...NEIGHBORS[cellOf(5, 5)]].sort((a, b) => a - b)).toEqual([
            cellOf(4, 5), cellOf(4, 6), cellOf(5, 4), cellOf(5, 6), cellOf(6, 4), cellOf(6, 5)
        ]);
    });

    it('隣は互いに隣で、自分自身や範囲外は含まない', () => {
        for (let s = 0; s < CELLS; s++) {
            NEIGHBORS[s].forEach(n => {
                expect(n).toBeGreaterThanOrEqual(0);
                expect(n).toBeLessThan(CELLS);
                expect(n).not.toBe(s);
                expect(NEIGHBORS[n]).toContain(s);
            });
        }
        // 右端と次の行の左端は続かない
        expect(NEIGHBORS[cellOf(3, 10)]).not.toContain(cellOf(4, 0));
        expect(NEIGHBORS[cellOf(3, 10)]).toContain(cellOf(4, 10));
        expect(NEIGHBORS[cellOf(3, 10)]).toHaveLength(4);
    });

    it('ブリッジは、1つ飛ばしで共通の隣がちょうど2つのマス（中のマスに6つ）', () => {
        expect(BRIDGES[cellOf(5, 5)]).toHaveLength(6);
        for (const [to, a, b] of BRIDGES[cellOf(5, 5)]) {
            expect(NEIGHBORS[cellOf(5, 5)]).not.toContain(to);
            expect(NEIGHBORS[cellOf(5, 5)]).toContain(a);
            expect(NEIGHBORS[to]).toContain(a);
            expect(NEIGHBORS[cellOf(5, 5)]).toContain(b);
            expect(NEIGHBORS[to]).toContain(b);
        }
        expect(BRIDGES[cellOf(4, 4)].some(([to]) => to === cellOf(6, 3))).toBe(true);
    });
});

describe('つながりの判定', () => {
    it('赤は上下の辺、青は左右の辺。辺の判定', () => {
        expect(onStartEdge(RED, cellOf(0, 7))).toBe(true);
        expect(onGoalEdge(RED, cellOf(10, 2))).toBe(true);
        expect(onStartEdge(BLUE, cellOf(4, 0))).toBe(true);
        expect(onGoalEdge(BLUE, cellOf(4, 10))).toBe(true);
        expect(onStartEdge(RED, cellOf(4, 0))).toBe(false);
    });

    it('赤が1列に並んで上下をつなぐと勝ち、並びは上から下の順', () => {
        const reds = Array.from({ length: SIZE }, (_, r) => [r, 3]);
        const board = boardOf(reds);
        expect(winPath(board, RED)).toEqual(reds.map(sq));
        expect(winnerColor(board)).toBe(RED);
        expect(winPath(board, BLUE)).toBeNull();
    });

    it('青が左右をつなぐと勝ち', () => {
        const blues = Array.from({ length: SIZE }, (_, c) => [4, c]);
        const board = boardOf([], blues);
        expect(winPath(board, BLUE)).toHaveLength(SIZE);
        expect(winnerColor(board)).toBe(BLUE);
    });

    it('左下がりの斜め（右上・左下の隣）はつながる。右下がりの斜め（左上・右下）は、隣ではないのでつながらない', () => {
        // (r, c) → (r+1, c-1) は隣。上の辺から下の辺まで、これを繰り返すと、10列ぶん左へずれる（左の辺まで届く）
        const zigzag = Array.from({ length: SIZE }, (_, r) => [r, 10 - r]);
        expect(isConnected(boardOf(zigzag), RED)).toBe(true);
        // (r, c) → (r+1, c+1) は隣ではない
        const diagonal = Array.from({ length: SIZE }, (_, r) => [r, r]);
        expect(isConnected(boardOf(diagonal), RED)).toBe(false);
    });

    it('1か所でも欠けるとつながらず、相手の石や別の色はつながりに数えない', () => {
        const reds = Array.from({ length: SIZE }, (_, r) => [r, 3]).filter(([r]) => r !== 6);
        expect(isConnected(boardOf(reds), RED)).toBe(false);
        expect(isConnected(boardOf(reds, [[6, 3]]), RED)).toBe(false);
        // 赤の石が青の辺に届いても、赤の勝ちにはならない
        expect(isConnected(boardOf(Array.from({ length: SIZE }, (_, c) => [4, c])), RED)).toBe(false);
    });

    it('空の盤・列の数え方・次に打つ色', () => {
        const empty = emptyBoard();
        expect(winnerColor(empty)).toBeNull();
        expect(legalMoves(empty)).toHaveLength(CELLS);
        expect(colorToMove(empty)).toBe(RED);
        const one = boardOf([[5, 5]]);
        expect(colorToMove(one)).toBe(BLUE);
        expect(countStones(boardOf([[1, 1], [2, 2]], [[3, 3]]))).toEqual({ red: 2, blue: 1, empty: CELLS - 3 });
        expect(coordName(cellOf(0, 0))).toBe('A1');
        expect(coordName(cellOf(3, 2))).toBe('C4');
        expect(coordName(cellOf(10, 10))).toBe('K11');
    });

    it('盤が埋まれば、必ずどちらかだけがつながる（引き分けがない）', () => {
        for (let seed = 1; seed <= 40; seed++) {
            const random = createRandom(seed);
            const board = emptyBoard();
            // 交互に置いて埋める（赤が1つ多い）。同じ数ずつ無作為に塗り分けても、ヘックスの定理で片方だけがつながる
            const order = legalMoves(board).sort(() => random() - 0.5);
            order.forEach((s, i) => { board[s] = i % 2 === 0 ? RED : BLUE; });
            expect(isConnected(board, RED) !== isConnected(board, BLUE)).toBe(true);
        }
    });
});

describe('CPU の距離の評価', () => {
    it('空の盤は赤と青で同じ距離。距離 0 は、つながっている（winPath と一致）', () => {
        const empty = Int8Array.from(emptyBoard());
        expect(distance(empty, RED)).toBe(distance(empty, BLUE));
        for (let seed = 1; seed <= 30; seed++) {
            const random = createRandom(seed);
            const board = emptyBoard();
            const count = 30 + Math.floor(random() * 70);
            legalMoves(board).sort(() => random() - 0.5).slice(0, count).forEach((s, i) => { board[s] = i % 2 === 0 ? RED : BLUE; });
            const b = Int8Array.from(board);
            expect(distance(b, RED) === 0, `赤 ${seed}`).toBe(isConnected(board, RED));
            expect(distance(b, BLUE) === 0, `青 ${seed}`).toBe(isConnected(board, BLUE));
        }
    });

    it('石を置くと自分の距離が縮み、つながると勝ちの評価になる', () => {
        const before = Int8Array.from(boardOf([[5, 4]]));
        const after = Int8Array.from(boardOf([[5, 4], [4, 4]]));
        expect(distance(after, RED)).toBeLessThan(distance(before, RED));
        const reds = Array.from({ length: SIZE }, (_, r) => [r, 3]);
        expect(evaluate(Int8Array.from(boardOf(reds)), RED)).toBe(WIN);
        expect(evaluate(Int8Array.from(boardOf(reds)), BLUE)).toBe(-WIN);
    });

    it('ブリッジで進む道は、石を1つずつ置く道より近い評価になる', () => {
        // 同じ数の石で、隣どうしより、ブリッジ（1つ飛ばし）で上下に伸ばした方が、残りの距離が短い
        const adjacent = Int8Array.from(boardOf([[3, 5], [4, 5]]));
        const bridged = Int8Array.from(boardOf([[3, 5], [5, 4]]));
        expect(distance(bridged, RED)).toBeLessThan(distance(adjacent, RED));
    });
});
