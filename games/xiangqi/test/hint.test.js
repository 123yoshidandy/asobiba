import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { KING, ROOK, BLACK, RED } from '../public/js/rules.js';
import { gameWith, boardOf } from './helpers.js';

describe('ヒント', () => {
    it('人がおすすめの手だけを動かしても、指せる手で進む（人が先手でも後手でも）', () => {
        for (const [level, humanSeat] of [['easy', 0], ['normal', 1]]) {
            const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
            if (humanSeat === 1) players.reverse();
            const game = new Game(players);
            for (let step = 0; step < 60 && !game.isOver(); step++) {
                if (game.current === humanSeat) {
                    const command = suggest(game, humanSeat);
                    expect(command).toBeTruthy();
                    expect(game.applyCommand(humanSeat, command), JSON.stringify(command)).toBe(true);
                } else runCpuStep(game);
            }
            // やさしい CPU は無作為に指すので、短く詰まされて終わることもある
            expect(game.isOver() || game.ply >= 60).toBe(true);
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

    it('1手で詰ませるなら、その手をすすめる', () => {
        const game = gameWith(boardOf([[KING, BLACK, 0, 4], [KING, RED, 9, 3], [ROOK, RED, 1, 8], [ROOK, RED, 5, 0]]));
        const command = suggest(game, 0);
        expect(game.applyCommand(0, command)).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.seatSide(0)).toBe(RED);
    });
});
