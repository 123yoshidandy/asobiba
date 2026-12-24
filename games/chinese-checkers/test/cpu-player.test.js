import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, think, runCpuStep, normalizeLevel, CPU_LEVELS, LEVELS } from '../public/js/cpu-player.js';
import { analyze, ALONG, VALUE, bestGain } from '../public/js/engine.js';
import { CORNERS, CELLS, holeAt, checkPath, initialBoard } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { at, setBoard } from './helpers.js';

const cpuGame = (n, level) => new Game(Array.from({ length: n }, (_, i) => ({ name: `C${i}`, isCPU: true, cpuLevel: level })));

describe('強さの名前', () => {
    it('3段階で、旧い id と知らない id は読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['expert', 'hard', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect([undefined, null, 'practice', 'x', 3].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal', 'normal']);
    });
});

describe('評価', () => {
    it('前進量：自分のゴールの先端に近いほど大きい。駒の価値は、位置だけで決まる（行って戻ると元に戻る）', () => {
        // 上の陣から下の陣（角 3）へ向かう席：下へ行くほど大きい
        expect(ALONG[3][at(16, 12)]).toBeGreaterThan(ALONG[3][at(8, 12)]);
        expect(ALONG[3][at(8, 12)]).toBeGreaterThan(ALONG[3][at(0, 12)]);
        expect(ALONG[3][at(8, 12)]).toBeCloseTo(0, 6);
        // 同じ前進量でも、軸から横にずれた穴は、価値が低い
        expect(VALUE[3][at(8, 12)]).toBeGreaterThan(VALUE[3][at(8, 4)]);
        // どの向きの陣も、同じ形（60度回した対応）
        expect(ALONG[0][at(0, 12)]).toBeCloseTo(ALONG[3][at(16, 12)], 6);
        expect(ALONG[1][at(4, 24)]).toBeCloseTo(ALONG[3][at(16, 12)], 6);
    });

    it('bestGain は、手を全部作って選んだときの最大値と一致する', () => {
        const board = initialBoard(2);
        const value = VALUE[3];
        const view = { board: [...board], count: 2, current: 0, players: [{ goal: 3 }, { goal: 0 }], trail: [] };
        const best = Math.max(...analyze(view, {}).map(m => m.score));
        expect(bestGain(Int8Array.from(board), 0, value)).toBeCloseTo(best, 9);
    });
});

describe('手の選び方', () => {
    it('どの強さも、検査を通る手を返す。ふつう・つよいは同じ局面で同じ手（乱数はビューから作る）', () => {
        const game = cpuGame(2, 'normal');
        const view = createGameView(game, 0);
        for (const level of CPU_LEVELS) {
            const move = chooseMove(view, level);
            expect(checkPath(game.board, 0, move.path).ok, level).toBe(true);
            expect(chooseMove(view, level)).toEqual(move);
        }
        expect(decide(view, 'normal')).toEqual({ type: 'move', path: chooseMove(view, 'normal').path });
    });

    it('やさしいは、いつも動ける手を打ち、止まらない（6人でも）', () => {
        const game = cpuGame(6, 'easy');
        for (let i = 0; i < 90; i++) {
            const before = game.commands.length;
            expect(runCpuStep(game), `手${i}`).toBe(true);
            expect(game.commands.length).toBe(before + 1);
        }
    });

    it('ふつう・つよいは、あと1手で全部入る手を打って勝つ', () => {
        for (const level of ['normal', 'strong']) {
            const game = cpuGame(2, level);
            game.board.fill(0);
            CORNERS[3].slice(1).forEach(i => { game.board[i] = 1; });
            game.board[holeAt(12, 8)] = 1;
            CORNERS[0].forEach(i => { game.board[i] = 2; });
            expect(runCpuStep(game)).toBe(true);
            expect(game.isOver(), level).toBe(true);
            expect(game.winner).toBe(0);
        }
    });

    it('連続ジャンプで長く進める手を選ぶ（ふつう・つよい）', () => {
        // (6,4) の駒が、右下へ (8,6) → (10,8) → (12,10) と3回飛べる。ほかの駒は1歩しか進めない
        for (const level of ['normal', 'strong']) {
            const game = cpuGame(2, level);
            setBoard(game, { 0: [[6, 4], [2, 12]], 1: [[7, 5], [9, 7], [11, 9], [14, 12]] });
            const move = chooseMove(createGameView(game, 0), level);
            expect(move.from, level).toBe(at(6, 4));
            expect(move.path, level).toEqual([at(6, 4), at(8, 6), at(10, 8), at(12, 10)]);
        }
    });

    it('つよいの読み：先の手のための橋を作る手を、1歩の手より高く見る', () => {
        const game = cpuGame(2, 'strong');
        const view = createGameView(game, 0);
        const scored = think(view, 'strong');
        const shallow = think(view, 'normal');
        expect(scored).toHaveLength(shallow.length);
        // 深さのぶん、点が変わる手がある
        expect(scored.some((m, i) => Math.abs(m.score - shallow[i].score) > 0.01)).toBe(true);
    });

    it('同じ形に戻る手には罰がつく（行ったり来たりを避ける）', () => {
        const game = cpuGame(2, 'normal');
        const first = game.moves().find(m => !m.jump);
        game.applyCommand(0, { type: 'move', path: first.path });
        game.applyCommand(1, { type: 'move', path: game.moves(1)[0].path });
        const view = createGameView(game, 0);
        const back = think(view, 'normal').find(m => m.from === first.to && m.to === first.from);
        const noTrail = think({ ...view, trail: [] }, 'normal').find(m => m.from === first.to && m.to === first.from);
        expect(back.score).toBeLessThan(noTrail.score - 3);
    });
});

describe('CPU どうしの試合', () => {
    it('ふつう・つよいは、どの人数でも、最後まで止まらずに終わる（2・3・4・6人）', () => {
        [[2, 'strong'], [3, 'strong'], [4, 'strong'], [6, 'strong'], [6, 'normal'], [4, 'normal']].forEach(([n, level], i) => {
            const { game } = playMatch({ levels: Array(n).fill(level), seed: i + 1 });
            expect(game.isOver(), `${n}人 ${level}`).toBe(true);
            expect(game.winner).not.toBe(null);
            // ゴールに10個、または9個（相手の駒が居座ったとき）
            expect(game.inGoal(game.winner)).toBeGreaterThanOrEqual(9);
        });
    }, 120000);

    it('1手の考える時間は、つよいでも 6人の試合で 0.5秒に収まる', () => {
        const { times } = playMatch({ levels: Array(6).fill('strong'), seed: 5 });
        const all = times.flat();
        expect(all.length).toBeGreaterThan(100);
        expect(Math.max(...all)).toBeLessThan(500);
    }, 120000);

    it('ふつうはやさしいに、つよいはふつうに勝ち越す（2人）', () => {
        const a = runMatches({ games: 8, a: 'normal', b: 'easy' });
        expect(a.stuck).toBe(0);
        expect(a.winsA).toBeGreaterThanOrEqual(7);
        const b = runMatches({ games: 12, a: 'strong', b: 'normal' });
        expect(b.stuck).toBe(0);
        expect(b.winsA).toBeGreaterThanOrEqual(9);
    }, 120000);

    it('やさしいどうしも、どの人数でも終わる（長引くと前進の手が増える）', () => {
        [2, 3, 4, 6].forEach(n => {
            const { game } = playMatch({ levels: Array(n).fill('easy'), seed: n });
            expect(game.isOver(), `${n}人`).toBe(true);
        });
    }, 120000);

    it('設定：つよいだけが先読みをする。3つの強さの設定の名前が揃っている', () => {
        expect(Object.keys(LEVELS)).toEqual(CPU_LEVELS);
        expect(LEVELS.strong.depth).toBeGreaterThan(1);
        expect(LEVELS.normal.depth).toBeUndefined();
        expect(CELLS).toBe(121);
    });
});
