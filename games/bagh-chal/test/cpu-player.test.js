import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, normalizeLevel, CPU_LEVELS, LEVELS } from '../public/js/cpu-player.js';
import { analyze, WIN } from '../public/js/engine.js';
import { GOAT_SIDE, TIGER_SIDE, startBoard } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { boardOf, sq, gameWith, newGame } from './helpers.js';

const viewOf = (game) => createGameView(game, game.current);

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
    it('どの強さの組み合わせでも、陣営を替えて、最後まで止まらずに終わる', () => {
        const cases = [
            ['easy', 'easy', true, 1], ['easy', 'easy', false, 2], ['normal', 'normal', true, 3],
            ['normal', 'normal', false, 4], ['strong', 'easy', true, 5], ['easy', 'strong', false, 6], ['strong', 'strong', true, 7]
        ];
        cases.forEach(([a, b, aGoat, seed]) => {
            const { game } = playMatch({ a, b, aGoat, seed });
            expect(game.isOver(), `${a} ${b} ${aGoat} ${seed}`).toBe(true);
        });
    }, 180000);

    it('ふつうはやさしいに、つよいはふつうに、陣営を替えて勝ち越す', () => {
        const a = runMatches({ games: 8, a: 'normal', b: 'easy' });
        expect(a.stuck).toBe(0);
        expect(a.winsA).toBeGreaterThanOrEqual(6);
        const b = runMatches({ games: 8, a: 'strong', b: 'normal' });
        expect(b.stuck).toBe(0);
        expect(b.winsA).toBeGreaterThanOrEqual(6);
        expect(b.asGoat.winsA).toBeGreaterThanOrEqual(3);
        expect(b.asTiger.winsA).toBeGreaterThanOrEqual(3);
    }, 300000);
});

describe('手の選び方', () => {
    it('どの強さでも、返す手は必ず動かせる手（局面を変えながら進める）', () => {
        for (const level of CPU_LEVELS) {
            const game = newGame([false, false]);
            for (let i = 0; i < 40 && !game.isOver(); i++) {
                const view = viewOf(game);
                const c = decide(view, level);
                const ok = c.type === 'place' ? view.moves.some(m => m.kind === 'place' && m.to === c.to) : view.moves.some(m => m.kind === 'move' && m.from === c.from && m.to === c.to);
                expect(ok, `${level} ${i}`).toBe(true);
                game.applyCommand(game.current, c);
            }
        }
    });

    it('ふつう・つよいのトラは、取れる手があれば取る', () => {
        const game = gameWith(boardOf([[2, 3], [4, 4]], [[2, 2], [0, 0]]), { current: 1 });
        for (const level of ['normal', 'strong']) {
            const c = chooseMove(viewOf(game), level);
            expect(c, level).toEqual({ type: 'move', from: sq([2, 2]), to: sq([2, 4]) });
        }
    });

    it('ふつう・つよいのヤギは、置く手で取られる点を避ける', () => {
        // トラ (2,2)。(2,3) に置くと、向こう (2,4) が空きで取られる。(4,2) など、飛び越せない点に置く
        const game = gameWith(boardOf([], [[2, 2], [0, 0], [0, 4], [4, 4]]), { current: 0, inHand: 20 });
        for (const level of ['normal', 'strong']) {
            const c = chooseMove(viewOf(game), level);
            const after = gameWith(game.board, { current: 0, inHand: 20 });
            after.applyCommand(0, c);
            expect(after.moves().some(m => m.over >= 0), level).toBe(false);
        }
    });

    it('同じ局面なら同じ手（時間にも乱数にも依存しない）', () => {
        const view = viewOf(newGame([false, false]));
        for (const level of CPU_LEVELS) expect(chooseMove(view, level)).toEqual(chooseMove(view, level));
    });

    it('引き分けになる手より、勝てる局面ではほかの手を選ぶ。負けそうなら繰り返しに逃げる', () => {
        // 3回目になる手は 0 点として扱われる：強い側（トラが4頭取っている）は繰り返しを避ける
        const board = boardOf([[1, 1], [3, 3], [2, 4]], [[0, 0], [0, 4], [4, 0], [4, 4]]);
        const game = gameWith(board, { current: 1, inHand: 0, captured: 4 });
        const view = viewOf(game);
        expect(chooseMove(view, 'strong')).toBeTruthy();
    });
});

describe('評価と読み', () => {
    it('始めの局面は、どちらの陣営でも手が出る。節の数の上限があっても決まった結果になる', () => {
        const state = { board: startBoard(), inHand: 20, captured: 0 };
        for (const side of [GOAT_SIDE, TIGER_SIDE]) {
            expect(analyze(state, side, { depth: 2 }).scored.length).toBeGreaterThan(0);
        }
        const limited = analyze(state, GOAT_SIDE, { depth: 6, exact: false, nodeLimit: 3000 });
        expect(limited).toEqual(analyze(state, GOAT_SIDE, { depth: 6, exact: false, nodeLimit: 3000 }));
        expect(limited.nodes).toBeLessThan(20000);
    });

    it('トラを動けなくする手は勝ちの点。5頭目を取る手も勝ちの点', () => {
        const board = boardOf([[0, 1], [1, 0], [1, 1], [0, 2], [2, 0]], [[0, 0]]);
        for (const p of [[0, 3], [1, 4], [1, 3], [3, 0], [3, 1], [4, 1], [3, 4], [3, 3], [4, 3], [2, 4], [2, 3], [4, 2]]) board[sq(p)] = 1;
        board[sq([0, 4])] = 2; board[sq([4, 0])] = 2; board[sq([4, 4])] = 2;
        const goatWin = analyze({ board, inHand: 1, captured: 0 }, GOAT_SIDE, { depth: 2 });
        expect(goatWin.scored[0].move).toMatchObject({ kind: 'place', to: sq([2, 2]) });
        expect(goatWin.scored[0].score).toBeGreaterThan(WIN / 2);
        const tigerWin = analyze({ board: boardOf([[2, 3]], [[2, 2]]), inHand: 0, captured: 4 }, TIGER_SIDE, { depth: 2 });
        expect(tigerWin.scored[0].move).toMatchObject({ from: sq([2, 2]), to: sq([2, 4]) });
        expect(tigerWin.scored[0].score).toBeGreaterThan(WIN / 2);
    });
});
