import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { gameWith, boardOf, sq } from './helpers.js';

describe('ヒント', () => {
    it('人がおすすめの手だけを動かしても、合法手で最後まで進む（人が攻め手でも守り手でも）', () => {
        for (const [level, size, humanSeat] of [['easy', 9, 0], ['normal', 9, 1]]) {
            const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
            if (humanSeat === 1) players.reverse();
            const game = new Game(players, { size });
            for (let step = 0; step < 320 && !game.isOver(); step++) {
                if (game.current === humanSeat) {
                    const command = suggest(game, humanSeat);
                    expect(command).toBeTruthy();
                    expect(game.applyCommand(humanSeat, command), JSON.stringify(command)).toBe(true);
                } else runCpuStep(game);
            }
            expect(game.isOver(), `${level} ${size}`).toBe(true);
        }
    }, 180000);

    it('人の番でなければ出さない', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true }]);
        expect(suggest(game, 1 - game.current)).toBeNull();
    });

    it('CPU の強さに関係なく、同じおすすめを出す', () => {
        const a = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'easy' }], { size: 9 });
        const b = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'strong' }], { size: 9 });
        expect(suggest(a, 0)).toEqual(suggest(b, 0));
    });

    it('1手で王を角に着けられるなら、その手をすすめる', () => {
        const game = gameWith(boardOf(11, [[5, 2], [0, 3]], [[6, 6]], [0, 7]), { current: 1 });
        expect(suggest(game, 1)).toEqual({ type: 'move', from: sq([0, 7]), to: sq([0, 10]) });
    });
});
