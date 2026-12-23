import { describe, it, expect } from 'vitest';
import { chooseMove, decide, think, normalizeLevel, CPU_LEVELS } from '../public/js/cpu-player.js';
import { analyze, evaluate, WIN } from '../public/js/engine.js';
import { BLACK, WHITE, CENTER, legalMoves, cellOf } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { boardOf, sq } from './helpers.js';

// 盤と手番から、CPU に渡すビューを作る（黒の席は0。pairs は席ごとの取った組）
const viewOf = (board, current, { ply = null, pairs = [0, 0], restrict = 'none' } = {}) => {
    const n = ply ?? board.filter(Boolean).length;
    return { board, current, blackSeat: 0, ply: n, pairs, restrict, moves: legalMoves(board, n, restrict) };
};

describe('強さの名前', () => {
    it('3段階で、旧い id と知らない id は読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['expert', 'hard', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect([undefined, null, 'practice', 'x'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal']);
    });
});

describe('CPU どうしの試合', () => {
    it('どの強さの組み合わせでも、制限ルールの有無にかかわらず、最後まで止まらずに終わる', () => {
        const pairs = [
            ...Array.from({ length: 3 }, (_, i) => [['easy', 'easy'], i, 'none']),
            ...Array.from({ length: 3 }, (_, i) => [['normal', 'normal'], i, i % 2 ? 'tournament' : 'none']),
            [['strong', 'easy'], 1, 'tournament'], [['easy', 'strong'], 2, 'none'], [['strong', 'normal'], 3, 'tournament']
        ];
        pairs.forEach(([levels, seed, restrict]) => {
            const { game } = playMatch({ levels, seed, restrict });
            expect(game.isOver(), `${levels} ${seed} ${restrict}`).toBe(true);
        });
    }, 180000);

    it('ふつうはやさしいに、つよいはふつうに勝ち越す（小さな標本。やさしいは盤の近くに無作為に置く）', () => {
        const a = runMatches({ games: 8, a: 'normal', b: 'easy' });
        expect(a.stuck).toBe(0);
        expect(a.winsA).toBeGreaterThanOrEqual(7);
        const b = runMatches({ games: 8, a: 'strong', b: 'normal' });
        expect(b.stuck).toBe(0);
        expect(b.winsA).toBeGreaterThan(b.winsB);
    }, 240000);
});

describe('手の選び方', () => {
    it('どの強さも、1手で勝てるなら5つ目を置く（やさしいは読むときだけなので除く）', () => {
        const board = boardOf([[9, 5], [9, 6], [9, 7], [9, 8]], [[8, 5], [8, 6], [3, 3], [14, 14]]);
        ['normal', 'strong'].forEach(level => {
            const move = chooseMove(viewOf(board, 0), level);
            expect([sq([9, 4]), sq([9, 9])], level).toContain(move);
        });
    });

    it('1手で勝てるのに相手の並びを止めるより、勝つ手を優先する', () => {
        const board = boardOf([[9, 5], [9, 6], [9, 7], [9, 8]], [[12, 5], [12, 6], [12, 7], [12, 8]]);
        const move = chooseMove(viewOf(board, 0), 'strong');
        expect([sq([9, 4]), sq([9, 9])]).toContain(move);
    });

    it('相手に4つ並べられたら、塞ぐ（5つにされる場所の片方）', () => {
        const board = boardOf([[3, 3], [3, 5]], [[9, 5], [9, 6], [9, 7], [9, 8]]);
        ['normal', 'strong'].forEach(level => {
            // 白の4つの両端のうち、5つ目になる場所の片方（もう片方は取れない）。開いた4つなら負けだが、ここは両端が空いているので、塞いでも負ける。端の1つを塞ぐ
            const move = chooseMove(viewOf(board, 0), level);
            expect([sq([9, 4]), sq([9, 9])], level).toContain(move);
        });
    });

    it('5組目が取れるなら、取る', () => {
        const board = boardOf([[9, 5], [3, 3]], [[9, 6], [9, 7], [14, 14]]);
        ['normal', 'strong'].forEach(level => {
            const move = chooseMove(viewOf(board, 0, { pairs: [4, 0] }), level);
            expect(move, level).toBe(sq([9, 8]));
        });
    });

    it('取った組が増えて勝ちに近い（3組→4組）なら、並べるだけの手より取る手を選ぶ（ふつう以上）', () => {
        const board = boardOf([[9, 5], [4, 4], [4, 5]], [[9, 6], [9, 7], [14, 14]]);
        ['normal', 'strong'].forEach(level => {
            expect(chooseMove(viewOf(board, 0, { pairs: [3, 0] }), level), level).toBe(sq([9, 8]));
        });
    });

    it('自分の2つが取られそうなら、守るか、ほかの大きな手を選ぶ（取られる手を放っておかない）', () => {
        // 黒の2つ(9,8)(9,9)の左に白(9,7)。白が(9,10)に置くと取られる。黒番：(9,10) を埋めるのが自然
        const board = boardOf([[9, 8], [9, 9]], [[9, 7], [3, 3], [14, 14]]);
        const move = chooseMove(viewOf(board, 0), 'strong');
        const after = [...board];
        after[move] = BLACK;
        // 選んだ手のあと、白が1手で取れないこと
        const view = viewOf(after, 1);
        const bad = view.moves.some(m => {
            const b = [...after];
            return [WHITE].some(() => {
                b[m] = WHITE;
                return b[cellOf(9, 8)] === BLACK && b[cellOf(9, 9)] === BLACK && m === sq([9, 10]);
            });
        });
        expect(bad).toBe(false);
    });

    it('最初の1手は中央。やさしくても、制限ルールの2手目は置ける範囲に置く', () => {
        ['easy', 'normal', 'strong'].forEach(level => {
            expect(chooseMove(viewOf(boardOf(), 0, { restrict: 'tournament' }), level)).toBe(CENTER);
        });
        const board = boardOf([[9, 9]], [[9, 10]]);
        ['easy', 'normal', 'strong'].forEach(level => {
            const view = viewOf(board, 0, { restrict: 'tournament' });
            const move = chooseMove(view, level);
            expect(view.moves, level).toContain(move);
        });
    });

    it('置けるところがなければ null。decide は place の形で返す', () => {
        expect(chooseMove({ ...viewOf(boardOf(), 0), moves: [] }, 'normal')).toBeNull();
        expect(decide(viewOf(boardOf(), 0), 'normal')).toEqual({ type: 'place', sq: CENTER });
    });

    it('同じ局面なら、同じ手を選ぶ（乱数は局面から作る）', () => {
        const board = boardOf([[9, 9], [10, 10]], [[9, 10], [11, 11]]);
        ['easy', 'normal', 'strong'].forEach(level => {
            expect(chooseMove(viewOf(board, 0), level)).toBe(chooseMove(viewOf(board, 0), level));
        });
    });

    it('候補の点は、勝てる手が一番高い', () => {
        const board = boardOf([[9, 5], [9, 6], [9, 7], [9, 8]], [[3, 3]]);
        const { scored } = think(viewOf(board, 0), 'strong');
        const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
        expect([sq([9, 4]), sq([9, 9])]).toContain(best.sq);
        expect(best.score).toBeGreaterThan(WIN / 2);
    });
});

describe('評価', () => {
    it('並びが長いほど、取った組が多いほど、有利。5つ並びは勝ち', () => {
        const caps = [0, 0, 0];
        const two = evaluate(Int8Array.from(boardOf([[9, 5], [9, 6]])), BLACK, caps, WHITE);
        const three = evaluate(Int8Array.from(boardOf([[9, 5], [9, 6], [9, 7]])), BLACK, caps, WHITE);
        expect(three).toBeGreaterThan(two);
        expect(two).toBeGreaterThan(0);
        expect(evaluate(Int8Array.from(boardOf([[9, 5], [9, 6], [9, 7], [9, 8], [9, 9]])), BLACK, caps, WHITE)).toBe(WIN);
        expect(evaluate(Int8Array.from(boardOf([[9, 5]])), BLACK, [0, 2, 0], WHITE)).toBeGreaterThan(evaluate(Int8Array.from(boardOf([[9, 5]])), BLACK, caps, WHITE));
    });

    it('白から見れば符号が逆になる（並びだけの局面）', () => {
        const board = Int8Array.from(boardOf([[9, 5], [9, 6], [9, 7]]));
        const caps = [0, 0, 0];
        expect(evaluate(board, BLACK, caps, WHITE)).toBeGreaterThan(0);
        expect(evaluate(board, WHITE, caps, WHITE)).toBeLessThan(0);
    });

    it('両側が空いた並びは、片側を塞がれた並びより高い', () => {
        const caps = [0, 0, 0];
        const open = evaluate(Int8Array.from(boardOf([[9, 6], [9, 7], [9, 8]])), BLACK, caps, WHITE);
        const closed = evaluate(Int8Array.from(boardOf([[9, 6], [9, 7], [9, 8]], [[9, 5]])), BLACK, caps, WHITE);
        expect(open).toBeGreaterThan(closed);
    });

    it('取られそうな2つ並びは、取る側の番のほうが不利', () => {
        const board = Int8Array.from(boardOf([[9, 8], [9, 9]], [[9, 7]]));
        const caps = [0, 0, 0];
        expect(evaluate(board, BLACK, caps, WHITE)).toBeLessThan(evaluate(board, BLACK, caps, BLACK));
    });

    it('analyze は深さを深くしても合法な候補だけを返し、局面は元に戻る', () => {
        const board = boardOf([[9, 9], [9, 10]], [[10, 10], [8, 8]]);
        const copy = [...board];
        const { scored, nodes } = analyze(board, BLACK, { caps: [0, 0, 0], ply: 4 }, { depth: 3, rootLimit: 6, breadth: { 2: 6, 1: 5 } });
        expect(board).toEqual(copy);
        expect(scored.length).toBeGreaterThan(0);
        expect(nodes).toBeGreaterThan(0);
        scored.forEach(({ sq: s }) => expect(board[s]).toBe(0));
    });
});

describe('ふつうの見落とし', () => {
    // 手数（乱数のもと）だけを変えて、同じ盤で 100 回選ぶ
    const picks = (board) => Array.from({ length: 100 }, (_, ply) => chooseMove(viewOf(board, 0, { ply: ply + 4 }), 'normal'));

    it('静かな局面では、ときどき読まずに打つので、手が散らばる', () => {
        expect(new Set(picks(boardOf([[9, 9], [10, 10]], [[9, 10], [11, 11]]))).size).toBeGreaterThan(10);
    });

    it('見落とすときでも、5つ目は置き、相手の5つ目は塞ぐ', () => {
        const win = picks(boardOf([[9, 5], [9, 6], [9, 7], [9, 8]], [[8, 5], [8, 6], [3, 3], [14, 14]]));
        win.forEach(move => expect([sq([9, 4]), sq([9, 9])]).toContain(move));
        const block = picks(boardOf([[9, 4], [3, 3]], [[9, 5], [9, 6], [9, 7], [9, 8]]));
        block.forEach(move => expect(move).toBe(sq([9, 9])));
    });
});
