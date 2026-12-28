// 強さの順の対局は時間がかかるので、別のファイルにして並行して流す
import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, chooseCommand, nextCpuSeat, cpuRandom, normalizeLevel } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { COLORS } from '../public/js/data.js';
import { players, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

// CPU だけで最後まで進めたゲーム
function playOut(n, seed, levels = ['normal', 'easy']) {
    const game = new Game(players(n, true).map((p, i) => ({ ...p, cpuLevel: levels[i % levels.length] })), { seed });
    let steps = 0;
    while (!game.isOver() && steps++ < 3000) runCpuStep(game);
    return game;
}

describe('CPU どうしの試合', () => {
    it('やさしい < ふつう（2人戦の勝ち数。席を入れ替えて、決まったシード）', () => {
        const r = runMatches({ games: 12, levels: ['easy', 'normal'], seedBase: 300 });
        expect(r.stuck).toBe(0);
        expect(r.wins[0]).toBeLessThan(r.wins[1]);
        expect(r.wins[1]).toBeGreaterThanOrEqual(10);
    }, 180000);

    it('ふつう < つよい（2人戦の勝ち数。席を入れ替えて、決まったシード）', () => {
        const r = runMatches({ games: 12, levels: ['strong', 'normal'], seedBase: 300 });
        expect(r.stuck).toBe(0);
        expect(r.wins[0]).toBeGreaterThanOrEqual(8);
    }, 180000);
});
