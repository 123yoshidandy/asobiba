import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, chooseCpuCommand, normalizeLevel, programsOf } from '../public/js/cpu-player.js';

const match = (levels, seed, board) => {
    const game = new Game(levels.map((cpuLevel, i) => ({ name: `C${i}`, isCPU: true, cpuLevel })), { seed, board });
    for (let i = 0; i < 200 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
    expect(game.isOver()).toBe(true);
    return game;
};

describe('CPU', () => {
    it('知らない強さは、ふつうにする', () => {
        expect(normalizeLevel('hard?')).toBe('normal');
    });

    it('同じ中身の札の並びは1つにする', () => {
        expect(programsOf(['f1', 'f1', 'f1', 'f1', 'f1', 'f1', 'f1', 'f1'])).toEqual([[0, 1, 2, 3]]);
    });

    it('どの盤・人数でも最後まで進む', () => {
        match(['strong', 'normal'], 1, 'works');
        match(['easy', 'easy', 'easy'], 2, 'belts');
        match(['normal', 'normal', 'normal', 'normal'], 3, 'holes');
    });

    it('ほかの人の手札と伏せた命令を変えても、選ぶ手は変わらない', () => {
        const game = new Game([{ name: 'A', isCPU: true, cpuLevel: 'strong' }, { name: 'B', isCPU: true }], { seed: 21 });
        const command = chooseCpuCommand(game, 0);
        game.hands[1] = ['u', 'u', 'u', 'u', 'l', 'l', 'l', 'l'];
        game.applyCommand(1, { type: 'program', cards: [0, 1, 2, 3] });
        expect(chooseCpuCommand(game, 0)).toEqual(command);
    });

    it('ふつうは、やさしいに勝ち越す', () => {
        let wins = 0;
        for (let i = 0; i < 6; i++) {
            const levels = i % 2 ? ['easy', 'normal'] : ['normal', 'easy'];
            const game = match(levels, 40 + i, 'works');
            if (game.winners.every(w => levels[w] === 'normal')) wins++;
        }
        expect(wins).toBeGreaterThanOrEqual(5);
    });
});
