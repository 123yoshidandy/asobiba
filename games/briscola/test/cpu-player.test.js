import { describe, it, expect } from 'vitest';
import { decide, unseenCards, runCpuStep, CPU_LEVELS } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import Game from '../public/js/game.js';
import { makeGame, players } from './helpers.js';

describe('CPU', () => {
    it.each(CPU_LEVELS)('%s は、手札から選ぶ', (level) => {
        const game = makeGame(3);
        const view = createGameView(game, game.turn);
        expect(view.hand).toContain(decide(view, level).card);
    });

    it('見えていない札の数は、相手の手札と山札（切り札の札を除く）に合う', () => {
        const view = createGameView(makeGame(5), 0);
        expect(unseenCards(view)).toHaveLength(3 + view.deckCount - 1);
    });

    it.each([2, 3, 4])('%d人の自動対局が最後まで進む', (count) => {
        const game = new Game(players(count, true), { seed: 21 });
        let guard = 0;
        while (!game.isOver() && guard++ < 60) expect(runCpuStep(game)).toBe(true);
        expect(game.isOver()).toBe(true);
    });

    it('強さの順に勝ち越す', () => {
        const strong = runMatches({ games: 40, a: 'strong', b: 'normal' });
        expect(strong.winsA).toBeGreaterThan(strong.winsB);
        const easy = runMatches({ games: 200, a: 'easy', b: 'random' });
        expect(easy.winsA / easy.played).toBeLessThan(0.85);
    });
});
