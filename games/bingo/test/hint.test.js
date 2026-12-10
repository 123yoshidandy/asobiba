import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, draw, setCard, fixDeck, markAll } from './helpers.js';

const rowCard = () => {
    const cells = Array(25).fill(0);
    const base = [1, 16, 31, 46, 61];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) cells[r * 5 + c] = base[c] + r;
    return cells;
};

describe('ヒント（印と宣言）', () => {
    it('出た数字があれば印をすすめ、全部つけたら、そろっていれば宣言をすすめる', () => {
        const game = makeGame(2, 3, { cards: 1 });
        setCard(game, 0, 0, rowCard());
        fixDeck(game, 1, 16, 31, 46, 61);
        for (let i = 0; i < 5; i++) draw(game);
        for (let step = 0; step < 5; step++) {
            const move = suggest(game, 0);
            expect(move.type).toBe('mark');
            expect(game.applyCommand(0, { ...move, t: game.lastT })).toBe(true);
        }
        expect(suggest(game, 0)).toEqual({ type: 'claim' });
        expect(game.applyCommand(0, { type: 'claim', t: game.lastT })).toBe(true);
        expect(suggest(game, 0)).toEqual({ type: 'close' });     // 宣言のあとは、受け付けを終える早送り
    });

    it('近い形に近づく印を先にすすめる', () => {
        const game = makeGame(2, 3, { cards: 1 });
        setCard(game, 0, 0, rowCard());
        // 1行目の 1, 16, 31, 46 を出して印をつけ、リーチにする。そのあと、1行目の最後の 61 と、ほかの行の 2 が出る
        fixDeck(game, 1, 16, 31, 46, 61, 2);
        for (let i = 0; i < 4; i++) draw(game);
        markAll(game, 0);
        draw(game);
        draw(game);
        const move = suggest(game, 0);
        expect(move).toEqual({ type: 'mark', card: 0, cell: 4 });          // 61（1行目の最後）が先
    });

    it('自動で印をつけるときは、印はすすめない', () => {
        const game = makeGame(2, 3, { cards: 1, auto: true });
        draw(game);
        expect(suggest(game, 0).type).not.toBe('mark');
    });
});
