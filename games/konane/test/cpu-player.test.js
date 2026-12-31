import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, chooseRemoval, decide, normalizeLevel, CPU_LEVELS, LEVELS } from '../public/js/cpu-player.js';
import { analyze, mobility, WIN } from '../public/js/engine.js';
import { FIRST, SECOND, startBoard, legalMoves, sideOfSeat } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { newGame, openedGame, boardOf, sq, gameWith } from './helpers.js';

const viewOf = (board, current = 0, extra = {}) => createGameView(gameWith(board, { current, ...extra }), current);

describe('強さの名前', () => {
    it('3段階で、旧い id と知らない id は読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['expert', 'hard', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect([undefined, null, 'practice', 'x'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal']);
        expect(Object.keys(LEVELS)).toEqual(CPU_LEVELS);
    });
});

describe('CPU どうしの試合', () => {
    it('どの強さの組み合わせでも、黒・白を替えて、6×6・8×8とも、最後まで止まらずに終わる', () => {
        const cases = [
            ['easy', 'easy', true, 1, 6], ['easy', 'easy', false, 2, 8], ['normal', 'normal', true, 3, 6], ['normal', 'normal', false, 4, 8],
            ['strong', 'easy', true, 5, 6], ['easy', 'strong', false, 6, 6]
        ];
        cases.forEach(([a, b, aFirst, seed, size]) => {
            const { game } = playMatch({ a, b, aFirst, seed, size });
            expect(game.isOver(), `${a} ${b} ${aFirst} ${seed} ${size}`).toBe(true);
        });
    }, 240000);

    it('ふつうはやさしいに、つよいはふつうに、黒・白を替えて勝ち越す（決まった乱数なので毎回同じ結果）', () => {
        const a = runMatches({ games: 8, a: 'normal', b: 'easy' });
        expect(a.stuck).toBe(0);
        expect(a.winsA).toBeGreaterThanOrEqual(6);
        const b = runMatches({ games: 8, a: 'strong', b: 'normal' });
        expect(b.stuck).toBe(0);
        expect(b.winsA).toBeGreaterThanOrEqual(6);
        expect(b.asFirst.winsA).toBeGreaterThanOrEqual(2);
        expect(b.asSecond.winsA).toBeGreaterThanOrEqual(2);
    }, 300000);
});

describe('手の選び方', () => {
    // 黒 (2,0) が (2,1) を飛び越えれば、白は動けなくなる（白の (0,3) には飛べる相手がない）。もう1つの手 (5,4)→(5,2) では白が動ける
    const winning = () => boardOf([[2, 0], [5, 4]], [[2, 1], [0, 3], [5, 3]]);

    it('どの強さも、1手で相手を動けなくして勝てるなら勝つ', () => {
        const board = boardOf([[2, 0], [5, 5]], [[2, 1], [0, 3]]);
        for (const level of CPU_LEVELS) {
            expect(chooseMove(viewOf(board), level), level).toEqual({ from: sq([2, 0]), to: sq([2, 2]) });
        }
    });

    it('ふつう・つよいは、勝てる手を選ぶ（ほかの手より勝ちの点が高い）', () => {
        const view = viewOf(winning());
        const { scored } = analyze(view.board, 6, FIRST, { depth: 2 });
        expect(Math.max(...scored.map(s => s.score))).toBeGreaterThanOrEqual(WIN / 2);
        for (const level of ['normal', 'strong']) {
            const m = chooseMove(view, level);
            expect(view.moves.some(x => x.from === m.from && x.to === m.to), level).toBe(true);
        }
    });

    it('やさしいも、必ず動かせる手を返す（局面を変えながら最後まで）', () => {
        const game = openedGame([false, false], { size: 8 });
        for (let i = 0; i < 100 && !game.isOver(); i++) {
            const view = createGameView(game, game.current);
            const c = decide(view, 'easy');
            expect(view.moves.some(m => m.from === c.from && m.to === c.to)).toBe(true);
            game.applyCommand(game.current, c);
        }
        expect(game.isOver()).toBe(true);
    });

    it('取り除く段階でも、どの強さも、取り除ける石を返す（黒・白とも）', () => {
        for (const level of CPU_LEVELS) {
            const game = newGame([false, false]);
            const v1 = createGameView(game, 0);
            const c1 = decide(v1, level);
            expect(c1.type).toBe('remove');
            expect(v1.removable).toContain(c1.sq);
            game.applyCommand(0, c1);
            const v2 = createGameView(game, 1);
            const c2 = decide(v2, level);
            expect(v2.removable).toContain(c2.sq);
            expect(game.applyCommand(1, c2)).toBe(true);
        }
        expect(chooseRemoval({ removable: [], phase: 'open1', board: startBoard(6), size: 6, ply: 0, current: 0 }, 'strong')).toBeNull();
    });

    it('同じ局面なら同じ手（時間にも乱数にも依存しない）', () => {
        const view = createGameView(openedGame(), 0);
        for (const level of CPU_LEVELS) expect(chooseMove(view, level)).toEqual(chooseMove(view, level));
        const opening = createGameView(newGame([false, false]), 0);
        for (const level of CPU_LEVELS) expect(chooseRemoval(opening, level)).toEqual(chooseRemoval(opening, level));
    });
});

describe('評価と読み', () => {
    it('動ける手の数を数える。動けない側は、読むと負け（点が負けの点）', () => {
        const board = boardOf([[2, 0]], [[2, 1], [2, 3]]);
        expect(mobility(board, 6, FIRST)).toBe(2);
        expect(mobility(board, 6, SECOND)).toBe(0);
        // 黒 (2,0) が2個とも飛び越えれば、白は動けなくなって勝ち。1個だけでは、白が飛び返せる
        const { scored } = analyze(board, 6, FIRST, { depth: 2 });
        const far = scored.find(s => s.to === sq([2, 4]));
        const near = scored.find(s => s.to === sq([2, 2]));
        expect(far.score).toBeGreaterThanOrEqual(WIN / 2);
        expect(near.score).toBeLessThan(far.score);
    });

    it('動ける手がなければ、読みの結果は空', () => {
        expect(analyze(boardOf([], [[1, 1]]), 6, FIRST, { depth: 3 }).scored).toEqual([]);
    });

    it('同じ局面なら同じ結果で、節の数の上限があっても決まった結果になる', () => {
        const game = openedGame([false, false], { size: 8 });
        const run = () => analyze(game.board, 8, FIRST, { depth: 8, exact: false, nodeLimit: 3000 });
        expect(run()).toEqual(run());
        expect(run().nodes).toBeLessThan(20000);
        const all = analyze(game.board, 8, FIRST, { depth: 2 });
        expect(all.scored).toHaveLength(legalMoves(game.board, FIRST, 8).length);
    });

});

describe('読みの結果の固定', () => {
    it('決まった局面の手の並び・点・節の数が変わらない（計算を速くしても同じ）', () => {
        const hash = createHash('sha1');
        for (const size of [6, 8]) {
            const game = newGame([false, false], { size });
            for (let ply = 0; ply < 40 && !game.isOver(); ply++) {
                const view = createGameView(game, game.current);
                if (view.phase === 'open1' || view.phase === 'open2') {
                    game.applyCommand(game.current, { type: 'remove', sq: view.removable[0] });
                    continue;
                }
                hash.update(JSON.stringify(analyze(view.board, size, sideOfSeat(game.current, view.firstSeat ?? 0), { depth: 8, exact: ply % 4 === 0, nodeLimit: 3000 })));
                const move = view.moves[(ply * 7) % view.moves.length];
                game.applyCommand(game.current, { type: 'move', from: move.from, to: move.to });
            }
        }
        expect(hash.digest('hex')).toBe('9a48bb0812119d192a3905a815eedd7c0a82f252');
    });
});
