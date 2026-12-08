import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { chooseCommand, runCpuStep, normalizeLevel } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, snapshot } from './helpers.js';

describe('CPU', () => {
    it('ビューだけで決め、同じビューなら同じ手を選び、ゲームの状態を変えない', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(players(4, true).map(p => ({ ...p, cpuLevel: level })), { seed: 11 });
            let steps = 0;
            while (!game.isOver() && steps++ < 20000) {
                const seat = game.actors().find(s => game.players[s].isCPU);
                const before = snapshot(game);
                const view = JSON.parse(JSON.stringify(createGameView(game, seat)));
                const a = chooseCommand(view, level);
                expect(chooseCommand(view, level)).toEqual(a);
                expect(snapshot(game)).toBe(before);
                if (!game.applyCommand(seat, a)) runCpuStep(game);
            }
            expect(game.isOver()).toBe(true);
        }
    });

    it('強さの順：やさしい < ふつう < つよい（3人戦）', () => {
        // 公平なら33%。やさしいは、ふつうにまったく勝てない
        const a = runMatches({ games: 90, levels: ['easy', 'normal', 'easy'] });
        expect(a.finished).toBe(90);
        expect(a.wins[1] / a.finished).toBeGreaterThan(0.9);
        // つよい1 対 ふつう2。公平なら33%
        const b = runMatches({ games: 300, levels: ['strong', 'normal', 'normal'] });
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.38);
    });

    it('2人・5人でも、どの強さでも最後まで進む', () => {
        for (const levels of [['easy', 'strong'], ['easy', 'normal', 'strong', 'easy', 'normal']]) {
            const r = runMatches({ games: 12, levels });
            expect(r.finished, levels.join()).toBe(12);
        }
    });

    it('normalizeLevel：旧い id を読み替える', () => {
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect([undefined, null, 'x', 'random', '__proto__'].map(normalizeLevel)).toEqual(Array(5).fill('normal'));
    });
});
