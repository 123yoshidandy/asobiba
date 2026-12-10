import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, normalizeLevel, CPU_LEVELS, LEVELS } from '../public/js/cpu-player.js';
import { analyze, WIN } from '../public/js/engine.js';
import { FOX_SIDE, GEESE_SIDE, startBoard } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { boardOf, sq, gameWith } from './helpers.js';

const viewOf = (board, current, opt = {}) => createGameView(gameWith(board, { current, ...opt }), current);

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
    it('どの強さの組み合わせでも、陣営を替えて、どの盤でも、最後まで止まらずに終わる', () => {
        const cases = [
            ['easy', 'easy', true, 1, 13, 'ortho'], ['easy', 'easy', false, 2, 17, 'diag'], ['normal', 'normal', true, 3, 15, 'ortho'],
            ['normal', 'normal', false, 4, 13, 'diag'], ['strong', 'easy', true, 5, 15, 'ortho'], ['easy', 'strong', false, 6, 17, 'ortho']
        ];
        cases.forEach(([a, b, aFox, seed, geese, variant]) => {
            const { game } = playMatch({ a, b, aFox, seed, geese, variant });
            expect(game.isOver(), `${a} ${b} ${aFox} ${seed} ${geese} ${variant}`).toBe(true);
        });
    }, 180000);

    it('ふつうはやさしいに、つよいはふつうに、陣営を替えて勝ち越す', () => {
        const a = runMatches({ games: 6, a: 'normal', b: 'easy', geese: 15 });
        expect(a.stuck).toBe(0);
        expect(a.winsA).toBeGreaterThanOrEqual(5);
        const b = runMatches({ games: 6, a: 'strong', b: 'normal', geese: 15 });
        expect(b.stuck).toBe(0);
        expect(b.winsA).toBeGreaterThanOrEqual(5);
        expect(b.asFox.winsA).toBeGreaterThanOrEqual(2);
        expect(b.asGeese.winsA).toBeGreaterThanOrEqual(2);
    }, 300000);
});

describe('手の選び方', () => {
    it('どの強さも、きつねは取れる手を選ぶ（連続して2羽取れるなら2羽）', () => {
        const board = boardOf([[3, 1], [3, 3], [6, 2], [6, 3], [6, 4], [5, 3]], [3, 0]);
        for (const level of CPU_LEVELS) {
            const move = chooseMove(viewOf(board, 0), level);
            expect(move.path, level).toEqual([sq([3, 0]), sq([3, 2]), sq([3, 4])]);
        }
    });

    it('ふつう・つよいのがちょうは、取られる手を避ける（その手のあと、きつねは取れない）', () => {
        // きつね (3,3) の隣に羽 (3,4)。向こう (3,5) を埋めるか、羽を逃がせば取られない
        const board = boardOf([[3, 4], [4, 5], [6, 2], [6, 3], [6, 4], [5, 3]], [3, 3]);
        for (const level of ['normal', 'strong']) {
            const game = gameWith(board, { current: 1 });
            game.applyCommand(1, { type: 'move', path: chooseMove(viewOf(board, 1), level).path });
            expect(game.moves().some(m => m.caps.length), level).toBe(false);
        }
    });

    it('がちょうは、前へ進まない手が10回目になる手を打たない（どの強さも）', () => {
        const board = startBoard(15);
        for (const level of CPU_LEVELS) {
            const view = viewOf(board, 1, { level });
            view.stall = 9;
            const move = chooseMove(view, level);
            const m = view.moves.find(x => x.path.join() === move.path.join());
            expect(m.fwd || m.capture, level).toBeTruthy();
        }
    });

    it('やさしいも、必ず動かせる手を返す（局面を変えながら30回）', () => {
        const game = gameWith(startBoard(15), {});
        for (let i = 0; i < 30 && !game.isOver(); i++) {
            const view = createGameView(game, game.current);
            const c = decide(view, 'easy');
            expect(view.moves.some(m => m.path.join() === c.path.join())).toBe(true);
            game.applyCommand(game.current, c);
        }
    });

    it('同じ局面なら同じ手（時間にも乱数にも依存しない）', () => {
        const view = viewOf(startBoard(15), 0);
        for (const level of CPU_LEVELS) expect(chooseMove(view, level)).toEqual(chooseMove(view, level));
    });
});

describe('評価と読み', () => {
    it('始めの局面は、どちらの陣営でも手が必ず出る。節の数の上限があっても決まった結果になる', () => {
        for (const variant of ['ortho', 'diag']) {
            for (const side of [FOX_SIDE, GEESE_SIDE]) {
                expect(analyze(startBoard(15), variant, side, { depth: 2 }).scored.length).toBeGreaterThan(0);
            }
        }
        const limited = analyze(startBoard(15), 'ortho', GEESE_SIDE, { depth: 6, exact: false, nodeLimit: 3000 });
        expect(limited).toEqual(analyze(startBoard(15), 'ortho', GEESE_SIDE, { depth: 6, exact: false, nodeLimit: 3000 }));
        expect(limited.nodes).toBeLessThan(20000);
    });

    it('きつねを動けなくする手の点は、勝ちの点', () => {
        const board = boardOf([[6, 2], [6, 4], [5, 2], [4, 3], [4, 0], [4, 1]], [6, 3]);
        const { scored } = analyze(board, 'ortho', GEESE_SIDE, { depth: 2 });
        expect(scored[0]).toMatchObject({ from: sq([5, 2]), to: sq([5, 3]) });
        expect(scored[0].score).toBeGreaterThan(WIN / 2);
    });
});
