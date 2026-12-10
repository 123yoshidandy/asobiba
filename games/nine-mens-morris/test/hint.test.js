import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { newGame, place } from './helpers.js';

describe('ヒント', () => {
    it('人がおすすめの手だけを打っても、合法手で最後まで進む', () => {
        for (const level of ['easy', 'normal']) {
            const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }]);
            for (let step = 0; step < 600 && !game.isOver(); step++) {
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
        const game = newGame([false, false]);
        // 白が a7・d7・g7 でミルを作る（黒は a1・g1 に置いた）
        [[0, 'a7'], [1, 'a1'], [0, 'd7'], [1, 'g1'], [0, 'g7']].forEach(([seat, name]) => expect(place(game, seat, name), name).toBe(true));
        expect(game.step()).toBe('remove');
        const command = suggest(game, 0);
        expect(command.type).toBe('remove');
        expect(game.legal().remove).toContain(command.pt);
    });

    it('人の番でなければ出さない', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true }]);
        expect(suggest(game, 1 - game.current)).toBeNull();
    });
});
