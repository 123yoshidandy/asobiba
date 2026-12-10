import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { gameWith, boardOf, sq } from './helpers.js';

describe('ヒント', () => {
    it('人がおすすめの手だけを動かしても、合法手で最後まで進む（人がきつねでもがちょうでも）', () => {
        for (const [level, variant, humanSeat] of [['easy', 'ortho', 0], ['normal', 'diag', 1]]) {
            const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
            if (humanSeat === 1) players.reverse();
            const game = new Game(players, { variant });
            for (let step = 0; step < 900 && !game.isOver(); step++) {
                if (game.current === humanSeat) {
                    const command = suggest(game, humanSeat);
                    expect(command).toBeTruthy();
                    expect(game.applyCommand(humanSeat, command), JSON.stringify(command)).toBe(true);
                } else runCpuStep(game);
            }
            expect(game.isOver(), `${level} ${variant}`).toBe(true);
        }
    }, 180000);

    it('人の番でなければ出さない', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true }]);
        expect(suggest(game, 1 - game.current)).toBeNull();
    });

    it('CPU の強さに関係なく、同じおすすめを出す', () => {
        const a = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'easy' }]);
        const b = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'strong' }]);
        expect(suggest(a, 0)).toEqual(suggest(b, 0));
    });

    it('2羽取れる連続があるなら、きつねにその手をすすめる', () => {
        const game = gameWith(boardOf([[3, 1], [3, 3], [6, 2], [6, 3], [6, 4], [5, 3]], [3, 0]));
        expect(suggest(game, 0)).toEqual({ type: 'move', path: [sq([3, 0]), sq([3, 2]), sq([3, 4])] });
    });
});
