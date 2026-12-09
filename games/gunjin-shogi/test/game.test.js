import { describe, it, expect } from 'vitest';
import Game, { MAX_PLIES } from '../public/js/game.js';
import { ARMY, zoneCells, squareOf } from '../public/js/rules.js';
import { newGame, startedGame, setPosition, snapshot } from './helpers.js';

const sq = (r, c) => squareOf(r, c);
const at = (game, s) => game.pieces.find(p => p.sq === s); // そのマスにいる駒（動かす前に捕まえておく）

describe('配置', () => {
    it('2人が同時に並べられ、そろうと対戦が始まる。先手はシードで決まる', () => {
        const game = newGame(3);
        expect(game.phase).toBe('setup');
        expect(game.actors()).toEqual([0, 1]);
        expect(game.applyCommand(1, { type: 'setup', layout: [...ARMY] })).toBe(true);
        expect(game.actors()).toEqual([0]);
        expect(game.phase).toBe('setup');
        expect(game.applyCommand(0, { type: 'setup', layout: [...ARMY].reverse() })).toBe(true);
        expect(game.phase).toBe('play');
        expect(game.actors()).toEqual([game.first]);
        expect(game.pieces).toHaveLength(42);
        expect(game.pieces.filter(p => p.alive && p.seat === 0)).toHaveLength(21);
    });

    it('駒の ID は配置したマスで決まり、種類とは関係がない', () => {
        const game = startedGame(4);
        zoneCells(0).forEach((s, i) => expect(game.pieces[i]).toMatchObject({ id: i, seat: 0, sq: s }));
        zoneCells(1).forEach((s, i) => expect(game.pieces[21 + i]).toMatchObject({ id: 21 + i, seat: 1, sq: s }));
    });

    it('正しくない配置・出し直し・配置の時間の手は断る', () => {
        const game = newGame(5);
        expect(game.applyCommand(0, { type: 'setup', layout: ARMY.slice(1) })).toBe(false);
        expect(game.applyCommand(0, { type: 'move', from: 40, to: 33 })).toBe(false);
        expect(game.applyCommand(0, { type: 'setup', layout: [...ARMY] })).toBe(true);
        expect(game.applyCommand(0, { type: 'setup', layout: [...ARMY] })).toBe(false);
        expect(game.commands).toHaveLength(1);
    });

    it('対戦が始まったら、配置は受け付けない', () => {
        const game = startedGame(6);
        expect(game.applyCommand(game.current, { type: 'setup', layout: [...ARMY] })).toBe(false);
    });
});

describe('対戦', () => {
    const board = (extra = {}, current = 0) => setPosition(newGame(1), {
        [sq(7, 3)]: [0, 'gunki'], [sq(0, 3)]: [1, 'gunki'], ...extra
    }, { current });
    const move = (game, from, to, seat = 0) => game.applyCommand(seat, { type: 'move', from, to });

    it('手番の人だけが、自分の駒を、動ける先へ動かせる', () => {
        const game = board({ [sq(4, 3)]: [0, 'shosa'], [sq(3, 3)]: [1, 'shoi'] });
        expect(move(game, sq(3, 3), sq(2, 3), 1)).toBe(false); // 相手の番
        expect(move(game, sq(3, 3), sq(2, 3))).toBe(false);    // 相手の駒
        expect(move(game, sq(4, 3), sq(2, 3))).toBe(false);    // 2マスは動けない
        const piece = at(game, sq(4, 3));
        expect(move(game, sq(4, 3), sq(4, 4))).toBe(true);
        expect(game.current).toBe(1);
        expect(piece).toMatchObject({ sq: sq(4, 4), moved: true, reach: 1 });
    });

    it('強い駒が当たると、相手の駒が取り除かれ、動いた駒が残る', () => {
        const game = board({ [sq(4, 3)]: [0, 'taisa'], [sq(3, 3)]: [1, 'shoi'] });
        const mine = at(game, sq(4, 3));
        const foe = at(game, sq(3, 3));
        expect(move(game, sq(4, 3), sq(3, 3))).toBe(true);
        expect(mine).toMatchObject({ alive: true, sq: sq(3, 3) });
        expect(foe.alive).toBe(false);
        expect(game.clashes).toEqual([{ ply: 1, seat: 0, attackerId: mine.id, defenderId: foe.id, outcome: 'win' }]);
        expect(game.board[sq(3, 3)]).toBe(mine.id);
    });

    it('弱い駒が当たると、動いた駒が取り除かれ、守った駒はそのまま', () => {
        const game = board({ [sq(4, 3)]: [0, 'shoi'], [sq(3, 3)]: [1, 'taisa'] });
        const mine = at(game, sq(4, 3));
        const foe = at(game, sq(3, 3));
        move(game, sq(4, 3), sq(3, 3));
        expect(mine.alive).toBe(false);
        expect(foe).toMatchObject({ alive: true, sq: sq(3, 3) });
        expect(game.board[sq(4, 3)]).toBe(-1);
        expect(game.clashes[0].outcome).toBe('lose');
    });

    it('同じ強さなら相打ちで、両方とも取り除かれる', () => {
        const game = board({ [sq(4, 3)]: [0, 'chui'], [sq(3, 3)]: [1, 'chui'] });
        const mine = at(game, sq(4, 3));
        const foe = at(game, sq(3, 3));
        move(game, sq(4, 3), sq(3, 3));
        expect([mine.alive, foe.alive]).toEqual([false, false]);
        expect(game.board[sq(3, 3)]).toBe(-1);
        expect(game.clashes[0].outcome).toBe('tie');
    });

    it('工兵は地雷を取り除き、ほかの駒は地雷に負ける', () => {
        const a = board({ [sq(4, 3)]: [0, 'kohei'], [sq(3, 3)]: [1, 'jirai'] });
        const engineer = at(a, sq(4, 3));
        const minefield = at(a, sq(3, 3));
        move(a, sq(4, 3), sq(3, 3));
        expect(minefield.alive).toBe(false);
        expect(a.board[sq(3, 3)]).toBe(engineer.id);
        const b = board({ [sq(4, 3)]: [0, 'taisho'], [sq(3, 3)]: [1, 'jirai'] });
        const general = at(b, sq(4, 3));
        const mineB = at(b, sq(3, 3));
        move(b, sq(4, 3), sq(3, 3));
        expect([general.alive, mineB.alive]).toEqual([false, true]);
    });

    it('飛行機は駒を飛び越えて、4マス先の相手に当たれる。reach に距離が残る', () => {
        const game = board({ [sq(6, 0)]: [0, 'hikoki'], [sq(5, 0)]: [0, 'shoi'], [sq(2, 0)]: [1, 'shoi'] });
        const flyer = at(game, sq(6, 0));
        const foe = at(game, sq(2, 0));
        expect(move(game, sq(6, 0), sq(2, 0))).toBe(true);
        expect(flyer).toMatchObject({ alive: true, sq: sq(2, 0), reach: 4 });
        expect(foe.alive).toBe(false);
    });

    it('軍旗を取ると、取った人の勝ち', () => {
        const game = board({ [sq(1, 3)]: [0, 'shoi'] });
        expect(move(game, sq(1, 3), sq(0, 3))).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.result).toBe('flag');
        expect(game.actors()).toEqual([]);
        expect(move(game, sq(0, 3), sq(1, 3), 1)).toBe(false);
    });

    it('相手に動かせる駒がなくなったら、その手を指した人の勝ち', () => {
        // 席1は、地雷と軍旗だけが残る（動かせない）。席0が、席1の唯一の動ける駒を取る
        const game = setPosition(newGame(1), {
            [sq(7, 3)]: [0, 'gunki'], [sq(0, 3)]: [1, 'gunki'], [sq(0, 4)]: [1, 'jirai'], [sq(4, 3)]: [0, 'taisa'], [sq(3, 3)]: [1, 'shoi']
        });
        move(game, sq(4, 3), sq(3, 3));
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.result).toBe('stuck');
    });

    it('決着がつかないまま上限の手数になると引き分け', () => {
        const game = board({ [sq(4, 3)]: [0, 'shosa'], [sq(3, 0)]: [1, 'shosa'] });
        game.ply = MAX_PLIES - 1;
        move(game, sq(4, 3), sq(4, 4));
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(null);
        expect(game.result).toBe('limit');
    });

    it('断られた操作は状態を変えない', () => {
        const game = startedGame(2);
        const before = snapshot(game);
        expect(game.applyCommand(game.current, { type: 'move', from: 0, to: 1 })).toBe(false);
        expect(game.applyCommand(game.current, { type: 'ふしぎ' })).toBe(false);
        expect(game.applyCommand(game.current, null)).toBe(false);
        expect(snapshot(game)).toBe(before);
    });
});

describe('Game の作り方', () => {
    it('2人でなければ作れない', () => {
        expect(() => new Game([{ name: 'a' }], {})).toThrow();
    });
});
