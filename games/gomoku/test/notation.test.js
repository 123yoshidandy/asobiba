import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { recordText } from '../public/js/notation.js';

const PLAYERS = [{ name: 'なまえ', isCPU: false }, { name: 'CPU', isCPU: true }];
const at = (r, c, size = 15) => r * size + c;
const play = (commands, options = {}) => {
    const game = new Game(PLAYERS, options);
    for (const command of commands) {
        if (!game.applyCommand(game.current, command)) throw new Error(game.lastError);
    }
    return createGameView(game, 0);
};
const put = (r, c) => ({ type: 'move', sq: at(r, c) });

describe('棋譜の文字', () => {
    it('列は左から A〜、行は下から 1〜（真ん中は H8）', () => {
        const view = play([put(7, 7), put(6, 8), put(14, 0), put(0, 14), { type: 'resign' }]);
        const [resigned] = [view.result.color === 1 ? '黒' : '白'];
        expect(recordText(view, { level: 'strong' })).toBe(`五目並べ 15路
黒：プレイヤー
白：CPU（つよい）
結果：${resigned}の勝ち

1.H8 2.I9 3.A1 4.O15
`);
        expect(resigned).toBe('白');
    });

    it('色の入れ替えは、手の並びに印を付ける', () => {
        const view = play([put(7, 7), { type: 'swap' }, put(6, 8), { type: 'resign' }], { swap: true });
        expect(recordText(view)).toContain('\n1.H8（ここで色を入れ替え） 2.I9\n');
    });

    it('対局の途中と、並びだけで表せない遊び方は出さない', () => {
        expect(recordText(play([put(7, 7)]))).toBeNull();
        for (const options of [{ variant: 'vanish' }, { field: 'torus' }]) {
            expect(recordText(play([put(7, 7), { type: 'resign' }], options))).toBeNull();
        }
    });
});
