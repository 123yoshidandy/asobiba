import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { pdnText, pdnSquare } from '../public/js/notation.js';

const PLAYERS = [{ name: 'なまえ', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: 'strong' }];

const move = (game, k = 0) => {
    const list = game.moves(game.current);
    return game.applyCommand(game.current, { type: 'move', path: list[k % list.length].path });
};
const resign = (game) => game.applyCommand(game.current, { type: 'resign' });
// 棋譜のマス番号の並びから、指し直す（末尾の 1-0 などは結果）
const replay = (text, options) => {
    const game = new Game(PLAYERS, options);
    const moves = text.split('\n\n')[1].trim().split(/\s+/).filter((t) => /^\d+[-x]/.test(t)).slice(0, -1);
    for (const token of moves) {
        const squares = token.split(/[-x]/).map(Number);
        const found = game.moves(game.current).find((m) => m.path.map((sq) => pdnSquare(sq)).join() === squares.join());
        if (!found || !game.applyCommand(game.current, { type: 'move', path: found.path })) throw new Error(token);
    }
    return game;
};

describe('PDN', () => {
    it('マス番号は先手の側が 1〜12。引き分けの提案は手に数えず、結果に反映する', () => {
        const game = new Game(PLAYERS);
        move(game);
        expect(game.applyCommand(game.current, { type: 'offerDraw' })).toBe(true);
        game.applyCommand(1 - game.current, { type: 'declineDraw' });
        move(game);
        resign(game);
        const text = pdnText(createGameView(game, 0));
        expect(text).toContain('[GameType "21"]');
        expect(text).toContain('[Result "1-0"]');
        expect(text.split('\n\n')[1]).toMatch(/^1\. (9|10|11|12)-1[3-6] 2[1-4]-(1[7-9]|20) 1-0\n$/);
    });

    it('読み戻すと同じ局面になる（ランダムな出だしは始めの局面を書く）', () => {
        for (const options of [{}, { opening: 'random', seed: 7 }]) {
            const game = new Game(PLAYERS, options);
            for (let i = 0; i < 40 && !game.isOver(); i++) move(game, i * 7 + 3);
            if (!game.isOver()) resign(game);
            const text = pdnText(createGameView(game, 0));
            if (options.opening) expect(text).toContain('[FEN "B:W');
            expect(replay(text, options).board).toEqual(game.board);
        }
    });

    it('対局の途中と、10×10・逆ルール・とんで来る王は出さない', () => {
        expect(pdnText(createGameView(new Game(PLAYERS), 0))).toBeNull();
        for (const options of [{ size: 10 }, { misere: true }, { flying: true }]) {
            const game = new Game(PLAYERS, options);
            move(game);
            resign(game);
            expect(pdnText(createGameView(game, 0))).toBeNull();
        }
    });
});
