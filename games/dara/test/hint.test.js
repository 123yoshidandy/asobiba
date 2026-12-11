import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { ptOf } from '../public/js/rules.js';
import { newGame, setPosition, move } from './helpers.js';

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

    it('取る段階では、取る駒をおすすめする', () => {
        const game = setPosition(newGame([false, false]), { b3: 1, c3: 1, d4: 1, a1: 2, e5: 2, f3: 2, b1: 2 });
        expect(move(game, 0, 'd4', 'd3')).toBe(true);
        expect(game.step()).toBe('remove');
        const command = suggest(game, 0);
        expect(command.type).toBe('remove');
        expect(game.legal().remove).toContain(command.pt);
    });

    it('取れる手があるとき、動かす段階で、その手をおすすめする', () => {
        const game = setPosition(newGame([false, false]), { b3: 1, c3: 1, d4: 1, a1: 2, e5: 2, f3: 2, b1: 2 });
        expect(suggest(game, 0)).toEqual({ type: 'move', from: ptOf('d4'), to: ptOf('d3') });
    });

    it('人の番でなければ出さない', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true }]);
        expect(suggest(game, 1 - game.current)).toBeNull();
    });
});
