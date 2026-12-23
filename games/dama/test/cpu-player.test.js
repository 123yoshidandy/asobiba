import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, normalizeLevel, CPU_LEVELS, LEVELS } from '../public/js/cpu-player.js';
import { analyze, WIN } from '../public/js/engine.js';
import { FIRST, legalMoves, positionKey, boardAfter } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { createRandom } from '../public/js/random.js';
import { newGame, boardOf, sq, pathOf, gameWith } from './helpers.js';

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
    it('どの強さの組み合わせでも、黒・白を替えて、最後まで止まらずに終わる', () => {
        const cases = [
            ['easy', 'easy', true, 1], ['easy', 'easy', false, 2], ['normal', 'normal', true, 3], ['normal', 'normal', false, 4],
            ['strong', 'easy', true, 5], ['easy', 'strong', false, 6]
        ];
        cases.forEach(([a, b, aFirst, seed]) => {
            const { game } = playMatch({ a, b, aFirst, seed });
            expect(game.isOver(), `${a} ${b} ${aFirst} ${seed}`).toBe(true);
        });
    }, 240000);

    it('ふつうはやさしいに、つよいはふつうに、黒・白を替えて勝ち越す（決まった乱数なので毎回同じ結果）', () => {
        const a = runMatches({ games: 8, a: 'normal', b: 'easy' });
        expect(a.stuck).toBe(0);
        expect(a.winsA).toBeGreaterThanOrEqual(6);
        const b = runMatches({ games: 4, a: 'strong', b: 'normal' });
        expect(b.stuck).toBe(0);
        expect(b.winsA).toBeGreaterThan(b.winsB);
        expect(b.winsA).toBeGreaterThanOrEqual(3);
    }, 300000);
});

describe('手の選び方', () => {
    it('どの強さも、必ず指せる手を返す（局面を変えながら最後まで）', () => {
        for (const level of CPU_LEVELS) {
            const game = newGame([false, false]);
            for (let i = 0; i < (level === 'strong' ? 30 : 120) && !game.isOver(); i++) {
                const view = createGameView(game, game.current);
                const c = decide(view, level);
                expect(view.moves.some(m => m.path.join() === c.path.join()), level).toBe(true);
                game.applyCommand(game.current, c);
            }
        }
    }, 240000);

    it('取る義務を守る：取れるときは取る手を返す', () => {
        const view = viewOf(boardOf([[4, 3], [5, 6]], [[3, 3], [0, 0]]));
        for (const level of CPU_LEVELS) expect(chooseMove(view, level).capture, level).toBeGreaterThan(0);
    });

    it('どの強さも、1手で相手の駒を全部取れるなら取る', () => {
        const view = viewOf(boardOf([[4, 3], [5, 6]], [[3, 3]]));
        for (const level of CPU_LEVELS) expect(chooseMove(view, level).path, level).toEqual(pathOf([4, 3], [2, 3]));
    });

    it('つよいは、連続ジャンプの経路まで含めて、指せる手を返す', () => {
        const view = viewOf(boardOf([[5, 1]], [[4, 1], [3, 2], [2, 3], [0, 0]]));
        expect(chooseMove(view, 'strong').path).toEqual(pathOf([5, 1], [3, 1], [3, 3], [1, 3]));
    });

    it('同じ局面なら同じ手（時間にも乱数にも依存しない）', () => {
        const view = createGameView(newGame([false, false]), 0);
        for (const level of CPU_LEVELS) expect(chooseMove(view, level)).toEqual(chooseMove(view, level));
    });

    it('有利なときは、同じ局面の繰り返し（引き分け）になる手を避ける', () => {
        // 黒の王が1つ多い。黒 (4,4)→(4,3) は3回目の局面になるので、ほかの手を選ぶ
        const board = boardOf([], [], [[4, 4], [0, 4]], [[0, 0]]);
        const game = gameWith(board);
        const view = createGameView(game, 0);
        const repeat = view.moves.find(m => m.path.join() === pathOf([4, 4], [4, 3]).join());
        const key = positionKey(boardAfter(view.board, repeat).board, 2);
        view.seen[key] = 2;
        for (const level of ['normal', 'strong']) expect(chooseMove(view, level).path.join(), level).not.toBe(repeat.path.join());
    });
});

describe('評価と読み', () => {
    it('動けない側は、読むと負け（点が負けの点）。駒がなければ読みの結果は空', () => {
        expect(analyze(boardOf([], [[1, 1]]), FIRST, { depth: 3 }).scored).toEqual([]);
        // 黒 (4,3) が飛べば白は全滅
        const { scored } = analyze(boardOf([[4, 3], [5, 6]], [[3, 3]]), FIRST, { depth: 2 });
        expect(Math.max(...scored.map(s => s.score))).toBeGreaterThanOrEqual(WIN / 2);
    });

    it('駒を多く取れる方が高い点になる', () => {
        const { scored } = analyze(boardOf([[5, 1]], [[4, 1], [3, 2], [2, 3], [0, 0]]), FIRST, { depth: 3 });
        expect(scored).toHaveLength(1);
        expect(scored[0].over).toHaveLength(3);
    });

    it('同じ局面なら同じ結果で、節の数の上限があっても決まった結果になる。手の数は rules.js と一致する', () => {
        const game = newGame([false, false]);
        const run = () => analyze(game.board, FIRST, { depth: 8, exact: false, nodeLimit: 3000 });
        expect(run()).toEqual(run());
        expect(run().nodes).toBeLessThan(20000);
        expect(analyze(game.board, FIRST, { depth: 2 }).scored).toHaveLength(legalMoves(game.board, FIRST).length);
    });

    it('読みの深さの上限と節の数の上限で止まる（時間は使わない）', () => {
        const game = newGame([false, false]);
        const r = analyze(game.board, FIRST, { depth: 30, exact: false, nodeLimit: 5000 });
        expect(r.depth).toBeLessThan(30);
        expect(r.nodes).toBeGreaterThan(0);
        expect(sq([2, 2])).toBe(18);
    });

    it('読みの手は rules.js の指せる手と一致する（王・最多取り・連続ジャンプも。ランダムに進めた局面で確かめる）', () => {
        const key = (from, to, over) => `${from}-${to}-${[...over].sort((x, y) => x - y).join(',')}`;
        let kingsSeen = 0;
        let multiSeen = 0;
        for (const seed of [1, 2, 3, 4, 5, 6]) {
            const game = newGame([false, false]);
            const random = createRandom(seed);
            for (let i = 0; i < 400 && !game.isOver(); i++) {
                const moves = game.moves();
                const side = game.seatSide(game.current);
                const expected = moves.map(m => key(m.from, m.to, m.over)).sort();
                const got = analyze(game.board, side, { depth: 1 }).scored.map(s => key(s.from, s.to, s.over)).sort();
                expect(got, `seed ${seed} ply ${i}`).toEqual(expected);
                if (game.board.some(v => v > 2)) kingsSeen++;
                if (moves.some(m => m.capture >= 2)) multiSeen++;
                const m = moves[Math.floor(random() * moves.length)];
                game.applyCommand(game.current, { type: 'move', path: m.path });
            }
        }
        expect(kingsSeen).toBeGreaterThan(20);
        expect(multiSeen).toBeGreaterThan(3);
    });
});

describe('ふつうの見落とし', () => {
    it('ふつうは、ときどき読みが指さない手を指す（見落とし）', () => {
        const game = newGame([false, false]);
        const random = createRandom(2);
        for (let i = 0; i < 6; i++) {
            const moves = game.moves();
            const m = moves[Math.floor(random() * moves.length)];
            game.applyCommand(game.current, { type: 'move', path: m.path });
        }
        const view = createGameView(game, game.current);
        const picks = () => Array.from({ length: 200 }, (_, n) => JSON.stringify(decide({ ...view, ply: n }, 'normal')));
        const { slip } = LEVELS.normal;
        let read;
        try {
            LEVELS.normal.slip = 0;
            read = new Set(picks());
        } finally {
            LEVELS.normal.slip = slip;
        }
        const missed = picks().filter(c => !read.has(c)).length;
        expect(missed).toBeGreaterThan(0);
        expect(missed).toBeLessThan(80);
    });
});
