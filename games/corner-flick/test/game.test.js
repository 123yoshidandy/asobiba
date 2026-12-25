import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runShot, initialCoins, freePos, strikerAt, STRIKER_R, COIN_R } from '../public/js/physics.js';
import { suggest } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { playMatch } from '../scripts/cpu-match.mjs';

const newGame = () => new Game([{ name: 'A' }, { name: 'B' }], { seed: 1 });
const flick = { type: 'flick', pos: 0, aim: 0, power: 0.6 };
// 裁きだけを確かめる：落ちた駒を指定する
const judge = (game, sunk, striker = false) => {
    const coins = game.state.coins.filter(c => !sunk.includes(c.id));
    return game.judge(game.current, { coins, sunk: game.state.coins.filter(c => sunk.includes(c.id)).map(c => ({ id: c.id, c: c.c })), striker });
};
const ids = (game, color) => game.state.coins.filter(c => c.c === color).map(c => c.id);

describe('物理', () => {
    it('駒は白9・黒9・赤1で、同じ打ち方は同じ結果になる', () => {
        const coins = initialCoins();
        expect([...'wbq'].map(c => coins.filter(x => x.c === c).length)).toEqual([9, 9, 1]);
        const a = runShot(coins, flick, 0);
        expect(runShot(coins, flick, 0)).toEqual(a);
        expect(a.coins.length + a.sunk.length).toBe(19);
    });

    it('打ち駒は駒と重ならない位置にずれる', () => {
        const at = strikerAt(0, 0);
        const coins = [{ id: 1, c: 'w', x: at.x, y: at.y }];
        const p = strikerAt(0, freePos(coins, 0, 0));
        expect(Math.hypot(p.x - at.x, p.y - at.y)).toBeGreaterThanOrEqual(STRIKER_R + COIN_R);
    });
});

describe('裁き', () => {
    it('自分の色を落とすと続けて打ち、打ち駒が落ちると駒が戻って番が移る', () => {
        const game = newGame();
        const seat = game.current;
        const own = game.colorOf(seat);
        expect(judge(game, [ids(game, own)[0]]).again).toBe(true);
        expect(game.current).toBe(seat);
        expect(judge(game, [ids(game, own)[0]], true).foul).toBe(true);
        expect(game.current).toBe(1 - seat);
        expect(game.left(own)).toBe(9);
    });

    it('落としていないときの反則は貸しになり、次に落とした駒で返す', () => {
        const game = newGame();
        const seat = game.current;
        const own = game.colorOf(seat);
        judge(game, [], true);
        expect(game.state.due[seat]).toBe(1);
        judge(game, []);
        judge(game, [ids(game, own)[0]]);
        expect(game.left(own)).toBe(9);
        expect(game.state.due[seat]).toBe(0);
    });

    it('赤は、次の打ちで自分の色を落とせば取れ、落とせなければ戻る', () => {
        const game = newGame();
        const own = game.colorOf(game.current);
        judge(game, [ids(game, own)[0]]);
        expect(judge(game, [1]).queen).toBe('pending');
        expect(judge(game, []).queen).toBe('back');
        expect(ids(game, 'q')).toEqual([1]);
        const seat = game.current;
        const mine = game.colorOf(seat);
        judge(game, [ids(game, mine)[0]]);
        judge(game, [1]);
        expect(judge(game, [ids(game, mine)[0]]).queen).toBe('covered');
        expect(game.state.queenBy).toBe(seat);
    });

    it('赤が片づくまで最後の駒は戻り、片づいていれば勝ち', () => {
        const game = newGame();
        const seat = game.current;
        const own = game.colorOf(seat);
        expect(judge(game, ids(game, own)).last).toBe(true);
        expect(game.left(own)).toBe(1);
        game.state.queenBy = seat;
        game.state.turn = seat;
        judge(game, ids(game, own));
        expect(game.findWinner(seat)).toEqual([seat]);
    });
});

describe('進行', () => {
    it('手番でない席と誤った操作は断り、状態を変えない', () => {
        const game = newGame();
        const before = JSON.stringify(game.persist());
        expect(game.applyCommand(1 - game.current, flick)).toBe(false);
        expect(game.applyCommand(game.current, { ...flick, power: 2 })).toBe(false);
        expect(JSON.stringify(game.persist())).toBe(before);
    });

    it('CPU どうしの対戦は最後まで進み、記録から同じ局面になる', () => {
        for (const levels of [['easy', 'easy'], ['normal', 'normal']]) {
            const game = playMatch({ levels, seed: 3 });
            expect(game.isOver()).toBe(true);
            const saved = game.persist();
            expect(Game.replay(saved.players, saved.options, saved.commands).state).toEqual(game.state);
        }
    });

    it('ビューにシードと記録を入れない', () => {
        expect(JSON.stringify(createGameView(newGame(), 0))).not.toMatch(/"seed"|commands/);
    });
});

describe('ヒント', () => {
    it('自分の番に打ち方を返し、状態は変えない', () => {
        const game = newGame();
        const before = JSON.stringify(game.persist());
        const hint = suggest(game, game.current);
        expect(JSON.stringify(game.persist())).toBe(before);
        expect(game.applyCommand(game.current, hint)).toBe(true);
    });
});
