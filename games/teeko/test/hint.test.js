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

    it('勝てる手があるとき、その手をおすすめする（置く段階・動かす段階）', () => {
        const placing = setPosition(newGame([false, false]), { a5: 1, b5: 1, c5: 1, a1: 2, e1: 2, c1: 2 }, { hand: [1, 2] });
        expect(suggest(placing, 0)).toEqual({ type: 'place', pt: ptOf('d5') });
        const moving = setPosition(newGame([false, false]), { a5: 1, b5: 1, c5: 1, d4: 1, a1: 2, e1: 2, c1: 2, e3: 2 });
        expect(suggest(moving, 0)).toEqual({ type: 'move', from: ptOf('d4'), to: ptOf('d5') });
    });

    it('相手の勝ちをふさぐ手をおすすめする', () => {
        const game = setPosition(newGame([false, false]), { a5: 2, b5: 2, c5: 2, a1: 1, e1: 1, c1: 1 }, { hand: [1, 1], current: 0 });
        expect(suggest(game, 0)).toEqual({ type: 'place', pt: ptOf('d5') });
    });

    it('人の番でなければ出さない', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true }]);
        expect(suggest(game, 1 - game.current)).toBeNull();
    });
});
