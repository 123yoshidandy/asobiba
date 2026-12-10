import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { cellsOf, setBoard } from './helpers.js';

describe('ヒント', () => {
    it('人がおすすめの手だけを打っても、打てる手で最後まで進む（人が先手でも後手でも）', () => {
        for (const [level, humanSeat] of [['easy', 0], ['normal', 1]]) {
            const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
            if (humanSeat === 1) players.reverse();
            const game = new Game(players);
            for (let step = 0; step < 100 && !game.isOver(); step++) {
                if (game.current === humanSeat) {
                    const command = suggest(game, humanSeat);
                    expect(command).toBeTruthy();
                    expect(game.applyCommand(humanSeat, command), JSON.stringify(command)).toBe(true);
                } else runCpuStep(game);
            }
            expect(game.isOver()).toBe(true);
        }
    }, 120000);

    it('人の番でなければ、終わっていれば出さない', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true }]);
        expect(suggest(game, 1 - game.current)).toBeNull();
        setBoard(game, cellsOf({ 0: 'XXX......', 4: 'XXX......', 8: 'XX.OO....' }), { current: 0, forced: 8 });
        game.applyCommand(0, { type: 'place', sq: 8 * 9 + 2 });
        expect(game.isOver()).toBe(true);
        expect(suggest(game, 0)).toBeNull();
    });

    it('CPU の強さに関係なく、同じおすすめを出す', () => {
        const a = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'easy' }]);
        const b = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'strong' }]);
        expect(suggest(a, 0)).toEqual(suggest(b, 0));
    });

    it('一手でゲームに勝てる場面では、その手をすすめる', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true }]);
        setBoard(game, cellsOf({ 0: 'XXX......', 8: 'XXX......', 4: 'XX.O.O...' }), { current: 0, forced: 4 });
        expect(suggest(game, 0)).toEqual({ type: 'place', sq: 4 * 9 + 2 });
    });
});
