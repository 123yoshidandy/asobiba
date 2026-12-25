import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { pdnText, squareText } from '../public/js/notation.js';

const PLAYERS = [{ name: 'なまえ', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: 'strong' }];

const move = (game, k = 0) => {
    const list = game.moves();
    return game.applyCommand(game.current, { type: 'move', path: list[k % list.length].path });
};
const resign = (game) => game.applyCommand(game.current, { type: 'resign' });
const replay = (text) => {
    const game = new Game(PLAYERS);
    const moves = text.split('\n\n')[1].trim().split(/\s+/).filter((t) => /^[a-h][1-8]/.test(t));
    for (const token of moves) {
        const squares = token.split(/[-x]/).join();
        const found = game.moves().find((m) => m.path.map(squareText).join() === squares);
        if (!found || !game.applyCommand(game.current, { type: 'move', path: found.path })) throw new Error(token);
    }
    return game;
};

describe('PDN', () => {
    it('座標で書き、引き分けの提案は手に数えず、合意は 1/2-1/2', () => {
        const game = new Game(PLAYERS);
        move(game);
        expect(game.applyCommand(game.current, { type: 'offerDraw' })).toBe(true);
        game.applyCommand(1 - game.current, { type: 'declineDraw' });
        move(game);
        expect(game.applyCommand(game.current, { type: 'offerDraw' })).toBe(true);
        game.applyCommand(1 - game.current, { type: 'acceptDraw' });
        const text = pdnText(createGameView(game, 0));
        expect(text).toContain('[GameType "30,W,8,8,A0,0"]');
        expect(text).toContain('[Result "1/2-1/2"]');
        expect(text.split('\n\n')[1]).toMatch(/^1\. [a-h][23]-[a-h][234] [a-h][67]-[a-h][567] 1\/2-1\/2\n$/);
    });

    it('読み戻すと同じ局面になる', () => {
        const game = new Game(PLAYERS);
        for (let i = 0; i < 60 && !game.isOver(); i++) move(game, i * 7 + 3);
        if (!game.isOver()) resign(game);
        expect(replay(pdnText(createGameView(game, 0))).board).toEqual(game.board);
    });

    it('対局の途中は出さない', () => {
        expect(pdnText(createGameView(new Game(PLAYERS), 0))).toBeNull();
    });
});
