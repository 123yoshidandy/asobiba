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
        const game = setPosition(newGame([false, false]), { 1: 1, 2: 1, 4: 2, 5: 2 });
        expect(suggest(game, 0)).toEqual({ type: 'place', to: ptOf('3') });
    });

    it('はじめの局面では、置ける点のどれかをおすすめする。動かす段階では、動かせる手をおすすめする', () => {
        const game = newGame([false, false]);
        const command = suggest(game, 0);
        expect(command.type).toBe('place');
        expect(game.legal().places).toContain(command.to);
        const moving = setPosition(newGame([false, false]), { 1: 1, 3: 1, 5: 1, 6: 1, 2: 2, 4: 2, 7: 2, 9: 2 });
        expect(suggest(moving, 0)).toEqual({ type: 'move', from: ptOf('5'), to: ptOf('8') });
    });

    it('人の番でなければ出さない', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true }]);
        expect(suggest(game, 1 - game.current)).toBeNull();
    });
});
