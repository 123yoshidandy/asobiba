import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { normalizeLevel, chooseMove, decide, runCpuStep, suggest, LEVELS } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { analyze } from '../public/js/engine.js';
import { applyMove, initialBoard } from '../public/js/rules.js';
import { players } from './helpers.js';

describe('強さの段階', () => {
    it('3段階。古い id と知らない id は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(normalizeLevel('easy')).toBe('easy');
        expect(normalizeLevel('strong')).toBe('strong');
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('expert')).toBe('strong');
        expect(normalizeLevel('practice')).toBe('normal');
        expect(normalizeLevel(undefined)).toBe('normal');
        expect(normalizeLevel('toString')).toBe('normal');
    });
});

describe('CPU の手', () => {
    it('どの強さでも、選べる穴を返す。同じ局面なら同じ手（乱数はビューから作る）', () => {
        const game = new Game(players([true, true]));
        for (const level of ['easy', 'normal', 'strong']) {
            const view = createGameView(game, 0);
            const pit = chooseMove(view, level);
            expect(view.moves).toContain(pit);
            expect(chooseMove(view, level)).toBe(pit);
            expect(decide(view, level)).toEqual({ type: 'move', pit });
        }
    });

    it('取れる手が一番得なら選ぶ（つよい）', () => {
        const game = new Game(players([true, true]));
        game.board = [1, 0, 0, 0, 0, 3, 5, 0, 0, 0, 0, 9, 0, 3];
        const { scored } = analyze(game.board, 0, { depth: 2 });
        const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
        expect(best.pit).toBe(0); // 穴 1 の向かい（11）の9個を取る
        expect(chooseMove(createGameView(game, 0), 'strong')).toBe(0);
    });

    it('ふつうは、たいてい一番の手を選ぶが、ときどき見落とす', () => {
        const game = new Game(players([true, true]));
        game.board = [1, 0, 0, 4, 3, 13, 12, 0, 0, 3, 0, 6, 1, 5]; // 石は合わせて48個（勝ちの線は、盤の石の半分）。一番の手は穴0
        const view = createGameView(game, 0);
        const slipped = Array.from({ length: 200 }, (_, ply) => chooseMove({ ...view, ply }, 'normal')).filter(pit => pit !== 0).length;
        expect(slipped).toBeGreaterThan(0);
        expect(slipped).toBeLessThan(40);
    });

    it('局面の上限で読みを止める（つよいが終わらないことはない）', () => {
        const r = analyze(initialBoard(), 0, LEVELS.strong);
        expect(r.nodes).toBeLessThan(LEVELS.strong.nodeLimit * 2 + 1000);
        expect(r.scored.length).toBe(6);
        expect(r.depth).toBeGreaterThanOrEqual(LEVELS.strong.depth);
    });

    it('終わった局面の手は、勝ち負けの値で返る', () => {
        const board = [0, 0, 0, 0, 0, 1, 20, 0, 0, 0, 0, 0, 3, 5];
        const { scored } = analyze(board, 0, { depth: 3 });
        expect(scored).toHaveLength(1);
        expect(scored[0].score).toBeGreaterThan(5000);
    });
});

// 小さな対戦で、強さの順（やさしい < ふつう < つよい）を確かめる。同じ局面なら同じ手なので、最初の数手を決まった手で変えて、先手後手を入れ替える
function match(a, b, seeds) {
    let winsA = 0;
    let winsB = 0;
    for (const seed of seeds) {
        for (const swap of [false, true]) {
            const levels = swap ? [b, a] : [a, b];
            const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })));
            // 最初の2手を seed で決める
            for (let k = 0; k < 2 && !game.isOver(); k++) {
                const moves = game.moves();
                game.applyCommand(game.current, { type: 'move', pit: moves[(seed + k * 3) % moves.length] });
            }
            let steps = 0;
            while (!game.isOver() && steps++ < 300) if (!runCpuStep(game)) break;
            expect(game.isOver()).toBe(true);
            if (game.winner === null) continue;
            if ((game.winner === 0) !== swap) winsA++;
            else winsB++;
        }
    }
    return { winsA, winsB };
}

describe('強さの差', () => {
    it('ふつうはやさしいに勝ち越す', () => {
        const r = match('normal', 'easy', [0, 1, 2, 3]);
        expect(r.winsA).toBeGreaterThan(r.winsB);
    });

    it('つよいはふつうにはっきり勝ち越す', () => {
        const r = match('strong', 'normal', [0, 1, 2, 3]);
        expect(r.winsA).toBeGreaterThan(r.winsB + 2);
    });
});

describe('ヒント', () => {
    it('suggest は強さの設定に関わらず、選べる手を返す。人の番でなければ null', () => {
        const game = new Game(players([false, true], 'easy'));
        const command = suggest(game, 0);
        expect(game.moves(0)).toContain(command.pit);
        expect(suggest(game, 1)).toBeNull();
        expect(applyMove(game.board, 0, command.pit).board).toBeTruthy();
    });
});
