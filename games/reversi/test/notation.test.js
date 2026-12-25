import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { sqOf } from '../public/js/rules.js';
import { recordText } from '../public/js/notation.js';

const PLAYERS = [{ name: 'なまえ', isCPU: false }, { name: 'CPU', isCPU: true }];
// 打ったあと、黒の勝ちで終局にする
const play = (names, options = {}) => {
    const game = new Game(PLAYERS, options);
    for (const name of names) {
        if (!game.applyCommand(game.current, { type: 'move', sq: sqOf(name) })) throw new Error(game.lastError);
    }
    game.phase = 'end';
    game.winner = 0;
    return createGameView(game, 0);
};

describe('棋譜の文字', () => {
    it('置いたマスを続けて書く（a1 が左上。初手の例は f5）', () => {
        const view = play(['f5', 'd6', 'c3', 'd3', 'c4']);
        expect(recordText(view, { level: 'easy' })).toBe(`リバーシ 8×8
黒：プレイヤー
白：CPU（やさしい）
結果：黒6 白3 黒の勝ち

f5d6c3d3c4
`);
    });

    it('対局の途中と、最初の盤が違う遊び方は出さない', () => {
        expect(recordText(createGameView(new Game(PLAYERS), 0))).toBeNull();
        expect(recordText(play(['f5'], { noCorners: true }))).toBeNull();
        expect(recordText(play(['f5'], { numbers: true }))).toBeNull();
    });
});
