import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

describe('ラウンドごとの記録', () => {
    it('終わってから、全ラウンドの加点と残り札をビューに入れる', () => {
        const game = makeGame(1, 4, { rounds: 3 });
        for (let i = 0; i < 5000 && !game.isOver(); i++) {
            expect(createGameView(game, 0).history).toEqual([]);
            runCpuStep(game, game.turn, PROFILES.strong);
        }
        const { history, players } = createGameView(game, 0);
        expect(history).toHaveLength(3);
        players.forEach((p, seat) => expect(history.reduce((sum, h) => sum + h.added[seat], 0)).toBe(p.score));
    });
});
