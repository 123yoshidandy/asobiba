import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { candleProgress, scoreCandleGame } from '../public/js/scoring.js';
import { simulateThrow, createSim, woodOf, ALL_STANDING, LANE_L } from '../public/js/physics.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';

const cpus = [{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }];

describe('キャンドルピン', () => {
    it('ストライクは次の2投、スペアは次の1投を足し、3投目の10本は10点だけ', () => {
        const score = scoreCandleGame([10, 3, 4, 2, 6, 4, 5, 1, 4]);
        expect(score.frames.slice(0, 4).map(f => f.score)).toEqual([17, 9, 15, 10]);
        expect(score.frames[2].marks).toEqual(['6', '/']);
        expect(score.frames[3].marks).toEqual(['5', '1', '4']);
    });

    it('全部ストライクは300点で、10フレーム目はいつも3投', () => {
        expect(scoreCandleGame(Array(12).fill(10)).total).toBe(300);
        const nine = Array(27).fill(1);
        expect(candleProgress([...nine, 1, 2]).done).toBe(false);
        expect(candleProgress([...nine, 1, 2, 3]).done).toBe(true);
        expect(candleProgress([...nine, 10])).toMatchObject({ fresh: true, rackBall: 0, done: false });
    });

    it('倒れたピンは次の球まで残り、フレームが変わると片付く', () => {
        const throwAt = { type: 'throw', x: 0.2, angle: -0.008, power: 0.6, hook: 0 };
        const game = new Game([{ name: 'a' }], { seed: 5, mode: 'candlepin' });
        expect(game.applyCommand(0, throwAt)).toBe(true);
        expect(game.wood.length).toBeGreaterThan(0);
        expect(createGameView(game, 0).wood).toEqual(game.wood);
        expect(createGameView(game, 0).events[0].wood).toEqual([]);
        while (game.progressOf(0).frame === 0) game.applyCommand(0, throwAt);
        expect(game.wood).toEqual([]);
        expect(game.standing).toBe(ALL_STANDING);
    });

    it('手前の線にかかった残り木は、片付ける', () => {
        const sim = createSim({ standing: 0, params: { x: 0, angle: 0, power: 0.5, hook: 0 }, noise: 1, kind: 'candle', wood: [[0, 0, LANE_L, 0], [1, 0.2, LANE_L - 0.7, 0]] });
        expect(woodOf(sim).map(w => w[0])).toEqual([0]);
    });

    it('残ったピンがなければ、今までどおりの結果になる', () => {
        const input = { standing: ALL_STANDING, params: { x: 0.2, angle: -0.008, power: 0.6, hook: 0 }, noise: 7 };
        expect(simulateThrow(input)).toEqual(simulateThrow({ ...input, kind: 'ten' }));
    });

    it('CPU どうしが最後まで進み、記録から再現できる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(cpus, { seed: 11, mode: 'candlepin' });
            for (let i = 0; i < 80 && !game.isOver(); i++) expect(runCpuStep(game, PROFILES[level])).toBe(true);
            expect(game.isOver()).toBe(true);
            const { players, options, commands } = game.persist();
            expect(Game.replay(players, options, commands).rolls).toEqual(game.rolls);
        }
    });
});
