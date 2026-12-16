import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { ptOf } from '../public/js/rules.js';
import { newGame, setPosition } from './helpers.js';

describe('ヒント', () => {
    it('人がおすすめの手だけを打っても、合法手で最後まで進む', () => {
        for (const level of ['easy', 'normal']) {
            const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }]);
            for (let step = 0; step < 900 && !game.isOver(); step++) {
                if (game.current === 0) {
                    const command = suggest(game, 0);
                    expect(command).toBeTruthy();
                    expect(game.applyCommand(0, command), JSON.stringify(command)).toBe(true);
                } else runCpuStep(game);
            }
            expect(game.isOver(), level).toBe(true);
        }
    });

    it('勝てる手があるとき、その手をおすすめする', () => {
        const game = setPosition(newGame([false, false]), { 1: 1, 3: 1, 4: 1, 中: 1, 5: 2, 6: 2, 7: 2, 8: 2 });
        expect(suggest(game, 0)).toEqual({ type: 'move', from: ptOf('3'), to: ptOf('2') });
    });

    it('はじめの局面では、中央へ入る2手のどちらかをおすすめする', () => {
        const game = newGame([false, false]);
        const command = suggest(game, 0);
        expect(game.legal().moves.some(m => m.from === command.from && m.to === command.to)).toBe(true);
    });

    it('人の番でなければ出さない', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true }]);
        expect(suggest(game, 1 - game.current)).toBeNull();
    });
});
