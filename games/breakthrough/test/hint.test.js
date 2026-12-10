import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { gameWith, boardOf, sq } from './helpers.js';

describe('ヒント', () => {
    it('人がおすすめの手だけを動かしても、合法手で最後まで進む（6×6・8×8、人が先手でも後手でも）', () => {
        for (const [level, size, humanSeat] of [['easy', 6, 0], ['normal', 6, 1], ['easy', 8, 1]]) {
            const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
            if (humanSeat === 1) players.reverse();
            const game = new Game(players, { size });
            for (let step = 0; step < 300 && !game.isOver(); step++) {
                if (game.current === humanSeat) {
                    const command = suggest(game, humanSeat);
                    expect(command).toBeTruthy();
                    expect(game.applyCommand(humanSeat, command), JSON.stringify(command)).toBe(true);
                } else runCpuStep(game);
            }
            expect(game.isOver(), `${level} ${size}`).toBe(true);
        }
    }, 120000);

    it('人の番でなければ出さない', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true }]);
        expect(suggest(game, 1 - game.current)).toBeNull();
    });

    it('CPU の強さに関係なく、同じおすすめを出す', () => {
        const a = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'easy' }], { size: 6 });
        const b = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'strong' }], { size: 6 });
        expect(suggest(a, 0)).toEqual(suggest(b, 0));
    });

    it('1手で最奥に届けるなら、その手をすすめる', () => {
        const game = gameWith(boardOf(6, [[1, 2]], [[4, 4], [3, 0]]), { size: 6 });
        const command = suggest(game, 0);
        expect(command).toEqual({ type: 'move', from: sq([1, 2], 6), to: expect.any(Number) });
        expect(Math.floor(command.to / 6)).toBe(0);
    });
});
