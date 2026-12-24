import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { aimPoint } from '../public/js/board.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }];

// ばらつきは最小（5mm）。リングの真ん中を狙えば、ねらいのリングに当たる
function throwAt(game, kind, number) {
    const { x, y } = aimPoint(kind, number);
    for (let seed = 1; seed < 500; seed++) {
        const copy = Game.replay(game.players, game.options, game.commands);
        const seat = copy.current;
        copy.applyCommand(seat, { type: 'throw', x, y, spread: 5, seed });
        const last = copy.events.filter(e => e.type === 'throw').at(-1);
        if (last.number === number && last.ring === { S: 'single', D: 'double', T: 'triple' }[kind]) return game.applyCommand(seat, { type: 'throw', x, y, spread: 5, seed });
    }
    throw new Error('当たらない');
}

describe('シャンハイ', () => {
    it('その回の数字だけが点。1回の番でシングル・ダブル・トリプルなら、その場で勝ち', () => {
        const game = new Game(players, { seed: 1, mode: 'shanghai' });
        const seat = game.current;
        throwAt(game, 'S', 20);
        expect(game.state.scores[seat]).toBe(0);
        throwAt(game, 'T', 1);
        expect(game.state.scores[seat]).toBe(3);
        throwAt(game, 'S', 1);
        const next = game.current;
        throwAt(game, 'D', 1);
        throwAt(game, 'S', 1);
        throwAt(game, 'T', 1);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([next]);
        expect(game.state.result.reason).toBe('shanghai');
    });

    it('7ラウンドで終わり、ビューに今の数字が出る。部屋でも選べる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong]) {
            const game = new Game(players, { seed: 7, mode: 'shanghai' });
            expect(createGameView(game, 0).target).toBe(1);
            let steps = 0;
            while (!game.isOver() && steps++ < 50) expect(runCpuStep(game, profile)).toBe(true);
            expect(game.isOver()).toBe(true);
            expect(steps).toBeLessThanOrEqual(42);
        }
        expect(definition.settings.validate({ mode: 'shanghai' }, definition.settings.defaults()).mode).toBe('shanghai');
        expect(createGameView(new Game(players, { seed: 1 }), 0).target).toBe(undefined);
    });
});
