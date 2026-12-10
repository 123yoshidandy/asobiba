import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';
import { scoreAt } from '../public/js/board.js';

const newGame = (seed, options = {}, n = 2) => new Game(Array.from({ length: n }, (_, i) => ({ name: `P${i}` })), { seed, ...options });

describe('ヒント（次に狙う場所）', () => {
    it('自分の番に、狙う場所を返す。それを投げられる。状態は変えない', () => {
        const game = newGame(1);
        const seat = game.current;
        const before = JSON.stringify(game.persist()) + JSON.stringify(game.state);
        const command = suggest(game, seat);
        expect(JSON.stringify(game.persist()) + JSON.stringify(game.state)).toBe(before);
        expect(command.type).toBe('throw');
        expect(command.label).toBeTruthy();
        expect(game.applyCommand(seat, command), game.lastError).toBe(true);
    });

    it('手番でない人・終わったあとには出さない', () => {
        const game = newGame(2);
        expect(suggest(game, 1 - game.current)).toBe(null);
    });

    it('CPU の強さによらない（つよいと同じ狙いと、ばらつき）', () => {
        const game = newGame(4);
        const first = suggest(game, game.current);
        game.level = 'easy'; // ゲームに持たせた強さは、ヒントに関わらない
        expect(suggest(game, game.current)).toEqual(first);
        expect(first).toEqual(chooseCpuCommand(game, game.current, PROFILES.strong));
    });

    it.each([['01', { mode: '01', start: 301, doubleOut: true }], ['カウントアップ', { mode: 'countup' }], ['クリケット', { mode: 'cricket' }]])('%s：全員がヒントの手だけを打っても、最後まで進む', (_, options) => {
        for (const n of [1, 2, 3]) {
            const game = newGame(7, options, n);
            for (let i = 0; i < 2000 && !game.isOver(); i++) {
                const seat = game.current;
                const command = suggest(game, seat);
                expect(game.applyCommand(seat, command), game.lastError).toBe(true);
            }
            expect(game.isOver(), `${_} ${n}人`).toBe(true);
        }
    });

    it('01 で上がれるとき、ヒントは上がる狙い（残り 32 なら D16）', () => {
        const game = newGame(3, { mode: '01', start: 301, doubleOut: true });
        const seat = game.current;
        game.state.scores[seat] = 32;
        const command = suggest(game, seat);
        expect(command.label).toBe('D16');
        expect(scoreAt(command.x, command.y)).toMatchObject({ ring: 'double', number: 16 });
    });

    it('クリケットのヒントは、数字（15〜20・ブル）を狙う', () => {
        const game = newGame(3, { mode: 'cricket' });
        const command = suggest(game, game.current);
        expect(command.label).toBe('T20');
        const seat = game.current;
        game.state.marks[seat][20] = 3;
        // 20 は閉じた。同点（0 対 0）なら、相手が閉じていない 20 で点を取る
        expect(suggest(game, seat).label).toBe('T20');
        // 点で先にいるなら、点より、残りの数字を閉じることを優先する（19）
        game.state.scores[seat] = 40;
        expect(suggest(game, seat).label).toBe('T19');
    });
});
