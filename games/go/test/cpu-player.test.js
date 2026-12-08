import { describe, it, expect, vi } from 'vitest';
import Game from '../public/js/game.js';
import { decide, runCpuStep, isCpuTurn, cpuSeat, normalizeLevel, PLAYOUTS, CPU_LEVELS } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, setPosition, at } from './helpers.js';

const FINAL = [
    '...XO....',
    '...XO....',
    '...XO....',
    '...XO....',
    '...XO....',
    '...XO....',
    '...XO....',
    '...XO....',
    '...XO....'
];

describe('CPU', () => {
    it('強さは3段階で、強いほど多く読む。盤が大きいほど回数を減らす', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        for (const size of [9, 13, 19]) {
            const counts = CPU_LEVELS.map(level => PLAYOUTS[level][size]);
            expect([...counts].sort((a, b) => a - b)).toEqual(counts);
        }
        expect(PLAYOUTS.strong[19]).toBeLessThanOrEqual(PLAYOUTS.strong[9]);
    });

    it('旧い強さの id は、今の3段階に読み替える', () => {
        expect(['expert', 'hard', 'strong'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['easy', 'normal', null, undefined, 'xyz', 'toString'].map(normalizeLevel)).toEqual(['easy', 'normal', 'normal', 'normal', 'normal', 'normal']);
        const game = new Game(players([false, true], 'strong'), { size: 9 });
        game.applyCommand(0, { type: 'move', sq: at(9, 4, 4) });
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            const view = createGameView(game, 1);
            expect(decide(view, 'expert')).toEqual(decide(view, 'strong'));
        } finally {
            vi.useRealTimers();
        }
    });

    it('やさしいは、読まずにほとんど無作為に打つ。いつも合法手で、人のパスにはパスで答える（局面が変われば手も変わる）', () => {
        const game = new Game(players([true, true]), { size: 9 });
        const picks = new Set();
        for (let i = 0; i < 20; i++) {
            const view = createGameView(game, game.current);
            const command = decide(view, 'easy');
            expect(command.type).toBe('move');
            expect(game.moves()).toContain(command.sq);
            picks.add(command.sq);
            expect(game.applyCommand(game.current, command)).toBe(true);
        }
        expect(picks.size).toBeGreaterThan(14);
        game.applyCommand(game.current, { type: 'pass' });
        expect(decide(createGameView(game, game.current), 'easy')).toEqual({ type: 'pass' });
    });

    it('CPU どうしの対局が、どの盤でも最後まで終わる', () => {
        for (const size of [9, 13]) {
            const r = runMatches({ games: 2, a: 'easy', b: 'easy', size, seedBase: size });
            expect(r.finished).toBe(2);
            expect(r.stuck).toBe(0);
        }
    });

    // 読みは回数で終わるが、時間（maxMs）の安全弁もある。遅い端末で時間で打ち切られて結果が変わらないように、
    // Date を止めて、回数だけで読ませる（端末の速さによらず、毎回同じ対局になる）
    it('ふつうは、やさしいに勝ち越す（9路）', () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            const r = runMatches({ games: 4, a: 'normal', b: 'easy', size: 9, seedBase: 11 });
            expect(r.finished).toBe(4);
            expect(r.winsA).toBeGreaterThanOrEqual(3);
        } finally {
            vi.useRealTimers();
        }
    });

    it('つよいは、ふつうに勝ち越す（9路）', () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            const r = runMatches({ games: 4, a: 'strong', b: 'normal', size: 9, seedBase: 21 });
            expect(r.finished).toBe(4);
            expect(r.winsA).toBeGreaterThan(r.winsB);
        } finally {
            vi.useRealTimers();
        }
    }, 120000);

    it('相手がパスし、今終わっても勝っているならパスする', () => {
        const game = new Game(players([false, true], 'normal'), { size: 9, komi: 6.5 });
        setPosition(game, FINAL, 0);
        game.applyCommand(0, { type: 'pass' });
        // 白（CPU）は地が9路の右4列で36、黒は左3列で27。白の勝ち → パス
        expect(decide(createGameView(game, 1), 'normal')).toEqual({ type: 'pass' });
    });

    it('序盤には、パスしない', () => {
        const game = new Game(players([true, false], 'normal'), { size: 9, komi: 6.5 });
        const command = decide(createGameView(game, 0), 'normal');
        expect(command.type).toBe('move');
    });

    it('死に石を決める段階では、確定する', () => {
        const game = new Game(players([false, true]), { size: 9 });
        game.applyCommand(0, { type: 'pass' });
        game.applyCommand(1, { type: 'pass' });
        expect(isCpuTurn(game)).toBe(true);
        expect(cpuSeat(game)).toBe(1);
        expect(runCpuStep(game)).toBe(true);
        expect(game.agreed).toEqual([false, true]);
        expect(isCpuTurn(game)).toBe(false);
    });

    it('人の番では動かない。ビューだけを見て、合法な手を返す', () => {
        const game = new Game(players([false, true]), { size: 9 });
        expect(runCpuStep(game)).toBe(false);
        game.applyCommand(0, { type: 'move', sq: at(9, 4, 4) });
        const view = createGameView(game, 1);
        const command = decide(JSON.parse(JSON.stringify(view)), 'easy');
        expect(command.type).toBe('move');
        expect(game.applyCommand(1, command)).toBe(true);
    });

    it('長すぎる対局は、パスで終わらせる', () => {
        const game = new Game(players([false, true]), { size: 9 });
        game.applyCommand(0, { type: 'move', sq: 0 });
        game.moveNumber = 9 * 9 * 3;
        expect(decide(createGameView(game, 1), 'easy')).toEqual({ type: 'pass' });
    });
});
