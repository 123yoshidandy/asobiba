import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { recordText, iccsSquare } from '../public/js/notation.js';

const PLAYERS = [{ name: 'なまえ', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: 'strong' }];

const move = (game, k = 0) => {
    const list = game.moves();
    const { from, to } = list[k % list.length];
    return game.applyCommand(game.current, { type: 'move', from, to });
};
const resign = (game) => game.applyCommand(game.current, { type: 'resign' });
const replay = (text) => {
    const game = new Game(PLAYERS);
    const moves = text.split('\n\n')[1].trim().split(/\s+/).filter((t) => /^[A-I]\d-/.test(t));
    for (const token of moves) {
        const found = game.moves().find((m) => `${iccsSquare(m.from)}-${iccsSquare(m.to)}` === token);
        if (!found || !game.applyCommand(game.current, { type: 'move', from: found.from, to: found.to })) throw new Error(token);
    }
    return game;
};

describe('棋譜（ICCS）', () => {
    it('赤の右の砲は H2-E2。引き分けの提案は手に数えず、投了は結果にする', () => {
        const game = new Game(PLAYERS);
        const first = game.moves().find((m) => iccsSquare(m.from) === 'H2' && iccsSquare(m.to) === 'E2');
        game.applyCommand(game.current, { type: 'move', from: first.from, to: first.to });
        expect(game.applyCommand(game.current, { type: 'offerDraw' })).toBe(true);
        game.applyCommand(1 - game.current, { type: 'declineDraw' });
        move(game);
        resign(game);
        const text = recordText(createGameView(game, 0));
        expect(text).toContain('[Format "ICCS"]');
        expect(text).toContain('[Result "0-1"]');
        expect(text.split('\n\n')[1]).toMatch(/^1\. H2-E2 [A-I]\d-[A-I]\d 0-1\n$/);
    });

    it('読み戻すと同じ局面になる', () => {
        const game = new Game(PLAYERS);
        for (let i = 0; i < 60 && !game.isOver(); i++) move(game, i * 7 + 3);
        if (!game.isOver()) resign(game);
        expect(replay(recordText(createGameView(game, 0))).board).toEqual(game.board);
    });

    it('対局の途中と伏せ駒は出さない', () => {
        expect(recordText(createGameView(new Game(PLAYERS), 0))).toBeNull();
        const game = new Game(PLAYERS, { hidden: true, seed: 3 });
        move(game);
        resign(game);
        expect(recordText(createGameView(game, 0))).toBeNull();
    });
});
