import { describe, it, expect } from 'vitest';
import Game, { blindsFor, endNote } from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const players = [0, 1, 2, 3].map(i => ({ name: `P${i}`, isCPU: true }));

describe('勝ち残り戦', () => {
    it.each(['easy', 'normal', 'strong'])('%s の CPU で、1人が残るまで進み、記録から再現できる', (level) => {
        const game = new Game(players, { seed: 9, knockout: 3 });
        let steps = 0;
        while (!game.isOver() && steps++ < 20000) runCpuStep(game, cpuActors(game)[0], PROFILES[level]);
        expect(game.isOver()).toBe(true);
        expect(game.players.filter(p => p.chips > 0)).toHaveLength(1);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(Game.replay(saved.players, saved.options, saved.commands).players).toEqual(game.players);
    });

    it('選んだ間隔で参加料が上がり、100/200 より先も上がる', () => {
        expect(blindsFor(3, 3)).toEqual([10, 20]);
        expect(blindsFor(4, 3)).toEqual([15, 30]);
        expect(blindsFor(19, 3)).toEqual([150, 300]);
        expect(blindsFor(1000)).toEqual([100, 200]);
    });

    it('設定のない保存は、ハンド数を決めた対戦', () => {
        const game = new Game(players, { seed: 9 });
        expect(game.options.knockout).toBeUndefined();
        expect(game.publicState().maxHands).toBe(20);
    });

    it('終わりの説明は、ハンド数の上限を出さない', () => {
        const view = { handNo: 12, maxHands: null, you: 0, players: [{ chips: 4000 }, { chips: 0 }] };
        expect(endNote(view)).toBe('12ハンドを戦って、勝ち残った人の勝ちです');
    });
});
