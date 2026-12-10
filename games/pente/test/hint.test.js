import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { CENTER } from '../public/js/rules.js';
import { gameFrom, sq } from './helpers.js';

describe('ヒント', () => {
    it('人がおすすめの手だけを打っても、合法手で最後まで進む（制限ルールで、人が後手のときも）', () => {
        for (const [level, restrict, humanSeat] of [['easy', 'none', 0], ['normal', 'tournament', 1]]) {
            const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
            if (humanSeat === 1) players.reverse();
            const game = new Game(players, { restrict });
            for (let step = 0; step < 361 && !game.isOver(); step++) {
                if (game.current === humanSeat) {
                    const command = suggest(game, humanSeat);
                    expect(command).toBeTruthy();
                    expect(game.applyCommand(humanSeat, command), JSON.stringify(command)).toBe(true);
                } else runCpuStep(game);
            }
            expect(game.isOver()).toBe(true);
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
        expect(suggest(a, 0)).toEqual({ type: 'place', sq: CENTER });
    });

    it('勝てる手があれば、それをすすめる', () => {
        const game = gameFrom([[9, 5], [9, 6], [9, 7], [9, 8]], [[3, 3], [3, 5], [5, 3], [5, 5]], { current: 0 });
        const command = suggest(game, 0);
        expect([sq([9, 4]), sq([9, 9])]).toContain(command.sq);
    });
});
