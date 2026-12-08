import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCommand, normalizeLevel } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players } from './helpers.js';

describe('CPU の乱数', () => {
    it('乱数を渡さなくても、同じ局面なら同じ手を選ぶ（Math.random を使わない）', () => {
        const game = new Game(players(true), { seed: 5 });
        const seat = game.actors()[0];
        const command = chooseCommand(createGameView(game, seat));
        expect(command).toBeTruthy();
        expect(chooseCommand(createGameView(game, seat))).toEqual(command);
    });
});

describe('CPU の強さ', () => {
    it('強さの順：やさしい < ふつう < つよい（ジャック側・刑事側のどちらでも）', () => {
        const wins = (jack, detective, games = 100) => runMatches({ games, jack, detective });
        // ふつうは、やさしいに圧勝する
        const a = wins('normal', 'easy');
        expect(a.jackWins / a.finished).toBeGreaterThan(0.9);
        const b = wins('easy', 'normal');
        expect(1 - b.jackWins / b.finished).toBeGreaterThan(0.9);
        // つよいは、ふつうに勝ち越す（ふつう同士は、ジャック側 約5割）
        const c = wins('strong', 'normal');
        expect(c.jackWins / c.finished).toBeGreaterThan(0.6);
        const d = wins('normal', 'strong');
        expect(1 - d.jackWins / d.finished).toBeGreaterThan(0.55);
    });

    it('normalizeLevel：旧い id を読み替える', () => {
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect([undefined, null, 'x', 'random', '__proto__'].map(normalizeLevel)).toEqual(Array(5).fill('normal'));
    });
});
