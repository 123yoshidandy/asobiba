import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { ptOf, CENTER } from '../public/js/rules.js';
import { newGame, setPosition } from './helpers.js';

describe('ヒント', () => {
    it('人がおすすめの手だけを打っても、合法手で最後まで進む（置く・動かす・続けて動かす）', () => {
        for (const level of ['easy', 'normal']) {
            const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }]);
            for (let step = 0; step < 1500 && !game.isOver(); step++) {
                if (game.current === 0) {
                    const command = suggest(game, 0);
                    expect(command).toBeTruthy();
                    expect(game.applyCommand(0, command), JSON.stringify(command)).toBe(true);
                } else runCpuStep(game);
            }
            expect(game.isOver(), level).toBe(true);
        }
    });

    it('置く段階のおすすめは、中央をのぞく空きマス', () => {
        const game = newGame([false, false]);
        const command = suggest(game, 0);
        expect(command.type).toBe('place');
        expect(command.pt).not.toBe(CENTER);
        expect(game.applyCommand(0, command)).toBe(true);
    });

    it('相手の駒を全部取れる手があるとき、その手をおすすめする', () => {
        const game = setPosition(newGame([false, false]), { a3: 1, b3: 2, c2: 1 });
        expect(suggest(game, 0)).toEqual({ type: 'move', from: ptOf('c2'), to: ptOf('c3') });
    });

    it('続けて動かすときは、その駒の取れる手をおすすめする', () => {
        const game = setPosition(newGame([false, false]), { a3: 1, b3: 2, c2: 1, d4: 2, d5: 1, e1: 2, a1: 1 });
        game.applyCommand(0, { type: 'move', from: ptOf('c2'), to: ptOf('c3') });
        expect(suggest(game, 0)).toEqual({ type: 'move', from: ptOf('c3'), to: ptOf('d3') });
    });

    it('人の番でなければ出さない', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true }]);
        expect(suggest(game, 1 - game.current)).toBeNull();
    });
});
