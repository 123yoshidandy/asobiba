import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { gameWith, boardOf, sq } from './helpers.js';

describe('ヒント', () => {
    it('人がおすすめの手だけを動かしても、合法手で最後まで進む（人が先手でも後手でも）', () => {
        for (const [level, humanSeat] of [['easy', 0], ['normal', 1]]) {
            const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
            if (humanSeat === 1) players.reverse();
            const game = new Game(players, {});
            for (let step = 0; step < 400 && !game.isOver(); step++) {
                if (game.current === humanSeat) {
                    const command = suggest(game, humanSeat);
                    expect(command).toBeTruthy();
                    expect(game.applyCommand(humanSeat, command), JSON.stringify(command)).toBe(true);
                } else runCpuStep(game);
            }
            expect(game.isOver(), `${level} ${humanSeat}`).toBe(true);
        }
    }, 240000);

    it('人の番でなければ出さない', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true }]);
        expect(suggest(game, 1 - game.current)).toBeNull();
    });

    it('CPU の強さに関係なく、同じおすすめを出す', () => {
        const a = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'easy' }]);
        const b = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'strong' }]);
        expect(suggest(a, 0)).toEqual(suggest(b, 0));
    });

    it('1手で相手の最後の駒を取れるなら、その手をすすめる', () => {
        const game = gameWith(boardOf([[4, 1], [5, 5]], [[1, 1]]), { current: 0 });
        expect(suggest(game, 0)).toEqual({ type: 'move', from: sq([4, 1]), to: sq([1, 1]) });
    });
});
