import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { gameWith, boardOf, sq } from './helpers.js';
import { RAT, ELEPHANT, DOG, CAT, LION, DEN } from '../public/js/rules.js';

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
            expect(game.isOver(), `${level}`).toBe(true);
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

    it('1手で相手の巣に入れるなら、その手をすすめる', () => {
        const game = gameWith(boardOf([[1, 3, 1, DOG], [8, 0, 1, CAT], [2, 6, 2, LION]]), { current: 0 });
        expect(suggest(game, 0)).toEqual({ type: 'move', from: sq([1, 3]), to: DEN[2] });
    });

    it('ネズミでゾウを取れるなら、その手をすすめる（取り返されない場面）', () => {
        const game = gameWith(boardOf([[2, 0, 1, RAT], [1, 0, 2, ELEPHANT], [8, 6, 1, CAT], [0, 6, 2, CAT]]), { current: 0 });
        expect(suggest(game, 0)).toEqual({ type: 'move', from: sq([2, 0]), to: sq([1, 0]) });
    });
});
