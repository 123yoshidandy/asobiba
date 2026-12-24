import { describe, it, expect } from 'vitest';
import Game, { DECK, bestWin } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: true }));
const autoPlay = (game, level = 'normal') => {
    for (let i = 0; i < 3000 && !game.isOver(); i++) expect(runCpuStep(game, game.actors()[0], level), game.lastError).toBe(true);
    return game;
};

describe('役', () => {
    it('10枚のうち3組できれば、あがり。点の高い組み方を選ぶ', () => {
        expect(bestWin([...'aaabbbdd'])).toBe(null);
        expect(bestWin([...'aaabbbccch']).points).toBe(100); // そろった＋仲間の3種類
        expect(bestWin([...'aaadddggge']).points).toBe(50);  // そろった＋3つの仲間
        expect(bestWin([...'aaaaaaaaah']).points).toBe(220);
        expect(bestWin([...'AaaaaadddB']).points).toBe(70);  // 同じ絵が2組＋キラキラ1
        expect(DECK.length).toBe(81);
    });
});

describe('進行', () => {
    it.each([2, 3, 4])('%i人の CPU だけの対局が終わる', (n) => {
        const game = autoPlay(new Game(players(n), { seed: n }));
        expect(game.isOver()).toBe(true);
        expect(game.history.length).toBe(3);
    });

    it('ほかの人の手と山とシードはビューに入らず、ロンできる人は本人にしか分からない', () => {
        const game = new Game(players(3), { seed: 3 });
        const view = createGameView(game, 1);
        expect(view.hand).toEqual(game.hands[1]);
        expect(JSON.stringify(view)).not.toContain('seed');
        expect(view.drawn === null || game.turn === 1).toBe(true);
        game.phase = 'claim';
        game.claims = [2];
        expect(createGameView(game, 0).turn).toBe(null);
        expect(createGameView(game, 2).turn).toBe(2);
    });

    it('記録からの再現', () => {
        const game = autoPlay(new Game(players(4), { seed: 9, rounds: '5' }));
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(again.scores).toEqual(game.scores);
        expect(again.history).toEqual(game.history);
    });
});
