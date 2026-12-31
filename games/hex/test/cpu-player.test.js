import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, think, shouldSwap, normalizeLevel, CPU_LEVELS, SWAP_LINE } from '../public/js/cpu-player.js';
import { analyze, candidates, distance, evaluate, WIN } from '../public/js/engine.js';
import { SIZE, RED, cellOf, emptyBoard, legalMoves } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { boardOf, sq } from './helpers.js';
import { createHash } from 'node:crypto';

// 盤と手番から、CPU に渡すビューを作る
const viewOf = (board, current, { ply = null, swap = false, canSwap = false } = {}) => ({
    board, current, redSeat: 0, ply: ply ?? board.filter(Boolean).length, swapEnabled: swap, canSwap,
    moves: legalMoves(board)
});

describe('強さの名前', () => {
    it('3段階で、旧い id と知らない id は読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['expert', 'hard', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect([undefined, null, 'practice', 'x'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal']);
    });
});

describe('CPU どうしの試合', () => {
    it('どの強さの組み合わせでも、スワップの有無にかかわらず、最後まで止まらずに終わる', () => {
        const pairs = [
            ...Array.from({ length: 5 }, (_, i) => [['easy', 'easy'], i, false]),
            ...Array.from({ length: 5 }, (_, i) => [['normal', 'normal'], i, i % 2 === 0]),
            [['strong', 'easy'], 1, true], [['easy', 'strong'], 2, true], [['strong', 'normal'], 3, false]
        ];
        pairs.forEach(([levels, seed, swap]) => {
            const { game } = playMatch({ levels, seed, swap });
            expect(game.isOver(), `${levels} ${seed}`).toBe(true);
        });
    }, 120000);

    it('ふつうはやさしいに、つよいはふつうに勝ち越す', () => {
        const a = runMatches({ games: 12, a: 'normal', b: 'easy' });
        expect(a.stuck).toBe(0);
        expect(a.winsA).toBeGreaterThanOrEqual(10);
        const b = runMatches({ games: 6, a: 'strong', b: 'normal', opening: 2 });
        expect(b.stuck).toBe(0);
        expect(b.winsA).toBeGreaterThan(b.winsB);
    }, 180000);
});

describe('手の選び方', () => {
    it('どの強さも、1手で勝てるなら、その手を選ぶ（やさしいは読むときだけなので除く）', () => {
        // 赤が4列目を上から10段ぶん並べた。下の辺（10段目）の (10,3) か (10,2) で勝ち
        const reds = Array.from({ length: SIZE - 1 }, (_, r) => [r, 3]);
        const blues = Array.from({ length: SIZE - 2 }, (_, r) => [r, 8]);
        const board = boardOf(reds, blues);
        const view = viewOf(board, 0);
        ['normal', 'strong'].forEach(level => expect([sq([10, 3]), sq([10, 2])], level).toContain(chooseMove(view, level)));
    });

    it('1手で負けるなら、相手の最後の1手を塞ぐ', () => {
        // 青が5行目の左から9マス（0〜8）と右端（10）を並べた。(5,9) を取られたら青の勝ち。赤の番
        const blues = [...Array.from({ length: 9 }, (_, c) => [5, c]), [5, 10]];
        const reds = [[2, 2], [2, 3], [8, 4], [8, 5], [8, 6], [1, 7]];
        const view = viewOf(boardOf(reds, blues), 0, { ply: blues.length + reds.length - 1 });
        ['normal', 'strong'].forEach(level => expect(chooseMove(view, level), level).toBe(sq([5, 9])));
    });

    it('やさしいは、いつでも空いているマスを選ぶ', () => {
        for (let ply = 0; ply < 30; ply++) {
            const game = new Game([{ name: 'a', isCPU: true, cpuLevel: 'easy' }, { name: 'b', isCPU: true, cpuLevel: 'easy' }]);
            for (let i = 0; i < ply && !game.isOver(); i++) game.applyCommand(game.current, decide(createGameView(game, game.current), 'easy'));
            if (game.isOver()) continue;
            const s = chooseMove(createGameView(game, game.current), 'easy');
            expect(game.moves()).toContain(s);
        }
    });

    it('ビューだけで決まり、同じ局面なら同じ手になる', () => {
        const v = viewOf(boardOf([[5, 5], [3, 6]], [[5, 6], [4, 4]]), 0);
        expect(chooseMove(v, 'normal')).toBe(chooseMove({ ...v }, 'normal'));
        expect(chooseMove(v, 'strong')).toBe(chooseMove({ ...v }, 'strong'));
        expect(think(v, 'normal').scored.length).toBeGreaterThan(3);
    });

    it('スワップなしの先手の1手目は、真ん中', () => {
        const v = viewOf(boardOf(), 0, { ply: 0 });
        expect(chooseMove(v, 'normal')).toBe(cellOf(5, 5));
        expect(chooseMove(v, 'strong')).toBe(cellOf(5, 5));
    });
});

describe('スワップの判断', () => {
    it('後手：1手目が強いマス（真ん中）ならスワップし、弱いマス（隅や辺）ならしない', () => {
        const center = viewOf(boardOf([[5, 5]]), 1, { swap: true, canSwap: true });
        const corner = viewOf(boardOf([[0, 0]]), 1, { swap: true, canSwap: true });
        const edge = viewOf(boardOf([[0, 4]]), 1, { swap: true, canSwap: true });
        ['normal', 'strong'].forEach(level => {
            expect(shouldSwap(center, level)).toBe(true);
            expect(decide(center, level)).toEqual({ type: 'swap' });
            expect(shouldSwap(corner, level)).toBe(false);
            expect(shouldSwap(edge, level)).toBe(false);
            expect(decide(corner, level).type).toBe('place');
        });
    });

    it('先手：スワップありのときは、スワップされない（有利さが線未満の）1手目を選ぶ', () => {
        const v = viewOf(boardOf(), 0, { ply: 0, swap: true });
        ['normal', 'strong'].forEach(level => {
            const s = chooseMove(v, level);
            const board = Int8Array.from(boardOf());
            board[s] = RED;
            expect(evaluate(board, RED), level).toBeLessThan(SWAP_LINE);
            expect(s).not.toBe(cellOf(5, 5));
        });
    });

    it('やさしいは、スワップするかどうかを気まぐれに決め、いつでも合法な手になる', () => {
        const seen = new Set();
        for (let i = 0; i < 40; i++) {
            const board = boardOf([[i % SIZE, (i * 3) % SIZE]]);
            const view = viewOf(board, 1, { swap: true, canSwap: true });
            const command = decide(view, 'easy');
            seen.add(command.type);
            if (command.type === 'place') expect(legalMoves(board)).toContain(command.sq);
        }
        expect(seen).toEqual(new Set(['swap', 'place']));
    });

    it('CPU の後手は、スワップできないときは swap を返さない', () => {
        const v = viewOf(boardOf([[5, 5]]), 1, { swap: true, canSwap: false });
        expect(shouldSwap(v, 'strong')).toBe(false);
        expect(decide(v, 'strong').type).toBe('place');
    });
});

describe('読み', () => {
    it('読む量は深さと候補の数で決まり、時間は使わない（局面の数が少ない）', () => {
        const board = boardOf([[5, 5]], [[5, 6]]);
        const r = analyze(board, RED, { depth: 3, breadth: { 2: 6 }, rootLimit: 6 });
        expect(r.nodes).toBeLessThan(200);
        expect(r.scored.length).toBeGreaterThan(0);
    });

    it('勝てる手は勝ちの点（WIN より大きい）になる', () => {
        const reds = Array.from({ length: SIZE - 1 }, (_, r) => [r, 3]);
        const r = analyze(boardOf(reds), RED, { depth: 2 });
        const best = Math.max(...r.scored.map(x => x.score));
        expect(best).toBeGreaterThan(WIN);
    });

    it('候補は空いているマスだけ', () => {
        const board = boardOf([[5, 5]], [[5, 6]]);
        const r = analyze(board, RED, { depth: 1, rootLimit: 40 });
        r.scored.forEach(({ sq: s }) => expect(board[s]).toBe(0));
        expect(r.scored.length).toBeGreaterThan(0);
    });
});

describe('ふつうのぶれ', () => {
    // 手数（乱数のもと）だけを変えて、同じ盤で 100 回選ぶ
    const picks = (board) => Array.from({ length: 100 }, (_, i) => chooseMove(viewOf(board, 0, { ply: i + 1 }), 'normal'));

    it('静かな局面では手が散らばるが、良い手ほど多く選ぶ', () => {
        const board = boardOf([[5, 5], [3, 6]], [[5, 6], [4, 4]]);
        const list = picks(board);
        expect(new Set(list).size).toBeGreaterThan(10);
        const { scored } = think(viewOf(board, 0), 'normal');
        const half = new Set(scored.slice(0, Math.floor(scored.length / 2)).map(x => x.sq)); // 評価の高い半分
        expect(list.filter(move => half.has(move)).length).toBeGreaterThan(60);
    });

    it('ぶれがあっても、つなげられるならつなぎ、相手の最後の1手は塞ぐ', () => {
        const win = picks(boardOf(Array.from({ length: SIZE - 1 }, (_, r) => [r, 3]), Array.from({ length: SIZE - 2 }, (_, r) => [r, 8])));
        win.forEach(move => expect([sq([10, 3]), sq([10, 2])]).toContain(move));
        const blues = [...Array.from({ length: 9 }, (_, c) => [5, c]), [5, 10]];
        const block = picks(boardOf([[2, 2], [2, 3], [8, 4], [8, 5], [8, 6], [1, 7]], blues));
        block.forEach(move => expect(move).toBe(sq([5, 9])));
    });
});

describe('読みの結果の固定', () => {
    it('決まった局面の距離・候補・点と節の数が変わらない（計算を速くしても同じ）', () => {
        const hash = createHash('sha1');
        for (const [size, shape] of [[7, 'rhombus'], [11, 'rhombus'], [13, 'rhombus'], [9, 'triangle']]) {
            const board = emptyBoard(size, shape);
            for (let ply = 0; ply < 24; ply++) {
                const color = 1 + (ply % 2);
                const b = Int8Array.from(board);
                const list = candidates(b, color, 6);
                hash.update(JSON.stringify([distance(b, 1), distance(b, 2), list]));
                if (ply % 8 === 7) hash.update(JSON.stringify(analyze(board, color, { depth: 3, rootLimit: 8 })));
                if (!list.length) break;
                board[list[(ply * 3) % list.length].sq] = color;
            }
        }
        expect(hash.digest('hex')).toBe('97e8c0a458fcc8f13b27f126dd14beeca6ca43f0');
    });
});
