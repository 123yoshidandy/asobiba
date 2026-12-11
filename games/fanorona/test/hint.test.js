import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { gameWith, boardOf, sq } from './helpers.js';

describe('ヒント', () => {
    it('人がおすすめの手だけを動かしても、合法手で最後まで進む（白でも黒でも）', () => {
        for (const [level, humanSeat] of [['easy', 0], ['normal', 1]]) {
            const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
            if (humanSeat === 1) players.reverse();
            const game = new Game(players);
            for (let step = 0; step < 4000 && !game.isOver(); step++) {
                if (game.current === humanSeat) {
                    const command = suggest(game, humanSeat);
                    expect(command).toBeTruthy();
                    expect(game.applyCommand(humanSeat, command), JSON.stringify(command)).toBe(true);
                } else runCpuStep(game);
            }
            expect(game.isOver(), level).toBe(true);
        }
    }, 120000);

    it('人の番でなければ出さない', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true }]);
        expect(suggest(game, 1 - game.current)).toBeNull();
    });

    it('CPU の強さに関係なく、同じおすすめを出す', () => {
        const a = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'easy' }]);
        const b = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'strong' }]);
        expect(suggest(a, 0)).toEqual(suggest(b, 0));
    });

    it('2つ取れる取り方があるなら、そちらをすすめる（連続して取れるときは続きを、止めどころも）', () => {
        // 後退で2個取れる動きと、1個取れる動き
        const game = gameWith(boardOf([[2, 5]], [[2, 4], [2, 3], [0, 8], [4, 8]]));
        const c = suggest(game, 0);
        expect(c).toEqual({ type: 'move', from: sq([2, 5]), to: sq([2, 6]), kind: 'withdraw' });
    });
});
