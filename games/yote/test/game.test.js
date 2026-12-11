import { describe, it, expect } from 'vitest';
import Game, { MAX_QUIET } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { ptOf, ptName, PIECES } from '../public/js/rules.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { newGame, setPosition, place, move, remove, snapshot, players } from './helpers.js';

describe('置く', () => {
    it('白が先手。盤は空で、交互に空いているマスのどこへでも置け、手持ちが減る', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.step()).toBe('act');
        expect(game.hand).toEqual([PIECES, PIECES]);
        expect(game.board.every(s => s === 0)).toBe(true);
        expect(game.legal().place).toHaveLength(30);
        expect(game.legal().moves).toEqual([]);
        expect(place(game, 0, 'a5')).toBe(true);
        expect(game.hand).toEqual([PIECES - 1, PIECES]);
        expect(game.current).toBe(1);
        expect(place(game, 1, 'a5')).toBe(false); // 埋まっている
        expect(game.lastError).toBeTruthy();
        expect(place(game, 1, 'f1')).toBe(true);
        expect(game.board[ptOf('a5')]).toBe(1);
        expect(game.board[ptOf('f1')]).toBe(2);
    });

    it('並べても、置くだけでは駒は取れない。縦か横に何個並べてもよい', () => {
        const game = setPosition(newGame([false, false]), { a3: 1, b3: 1, c3: 1, a1: 2, f5: 2 }, { hand: [5, 5] });
        expect(place(game, 0, 'd3')).toBe(true);
        expect(game.step()).toBe('act');
        expect(game.current).toBe(1);
        expect(game.countsOf(1).total).toBe(7);
    });

    it('手持ちがなければ置けない。違う番の人・正しくない操作は断り、状態を変えない', () => {
        const game = setPosition(newGame([false, false]), { a5: 1, f1: 2 }, { hand: [0, 3] });
        const before = snapshot(game);
        expect(place(game, 0, 'c3')).toBe(false);
        expect(game.lastError).toContain('置く駒');
        expect(place(game, 1, 'c3')).toBe(false); // 相手の番
        [null, 'place', { type: 'pass' }, { type: 'place', pt: 99 }, { type: 'place', pt: 'a5' }, { type: 'remove', pt: ptOf('f1') }].forEach(command => {
            expect(game.applyCommand(0, command)).toBe(false);
        });
        expect(snapshot(game)).toBe(before);
    });
});

describe('歩く', () => {
    it('縦か横に1マス、空きへ歩く。ななめ・埋まったマス・2マス先・自分の駒でないものは断る', () => {
        const game = setPosition(newGame([false, false]), { c3: 1, d3: 1, f1: 2 }, { hand: [0, 0] });
        const before = snapshot(game);
        expect(move(game, 0, 'c3', 'd4')).toBe(false);   // ななめ
        expect(move(game, 0, 'c3', 'd3')).toBe(false);   // 埋まっている
        expect(move(game, 0, 'c3', 'c5')).toBe(false);   // 2マス先で、跳び越す駒もない
        expect(move(game, 0, 'f1', 'e1')).toBe(false);   // 相手の駒
        expect(move(game, 0, 'e5', 'e4')).toBe(false);   // 駒がない
        expect(snapshot(game)).toBe(before);
        expect(move(game, 0, 'c3', 'c4')).toBe(true);
        expect(game.board[ptOf('c3')]).toBe(0);
        expect(game.board[ptOf('c4')]).toBe(1);
        expect(game.current).toBe(1);
        expect(game.countsOf(1).total).toBe(1);
    });

    it('手持ちが残っていても、歩ける（置くか歩くかは、手番ごとに選ぶ）', () => {
        const game = setPosition(newGame([false, false]), { c3: 1, f1: 2 }, { hand: [4, 4] });
        expect(game.legal().place.length).toBeGreaterThan(0);
        expect(game.legal().moves.length).toBeGreaterThan(0);
        expect(move(game, 0, 'c3', 'c4')).toBe(true);
        expect(game.hand).toEqual([4, 4]);
    });
});

describe('跳ぶ', () => {
    it('隣の相手の駒を跳び越して、すぐ先の空きに着く。跳び越した駒は取れ、続けてボーナスの取る駒を選ぶ', () => {
        const game = setPosition(newGame([false, false]), { c3: 1, d3: 2, a1: 2, e5: 2 }, { hand: [0, 0] });
        expect(game.legal().moves.filter(m => m.over !== null)).toEqual([{ from: ptOf('c3'), to: ptOf('e3'), over: ptOf('d3') }]);
        expect(move(game, 0, 'c3', 'e3')).toBe(true);
        expect(game.board[ptOf('c3')]).toBe(0);
        expect(game.board[ptOf('d3')]).toBe(0);
        expect(game.board[ptOf('e3')]).toBe(1);
        // 同じ人が、ボーナスで取る駒を選ぶ段階（相手の盤の上の駒は、跳び越した駒のほかに a1・e5）
        expect(game.step()).toBe('remove');
        expect(game.current).toBe(0);
        expect(game.legal().remove.map(ptName).sort()).toEqual(['a1', 'e5']);
        expect(game.legal().moves).toEqual([]);
        expect(move(game, 0, 'e3', 'e4')).toBe(false);
        expect(place(game, 0, 'a3')).toBe(false);
        expect(remove(game, 0, 'c3')).toBe(false); // 自分の駒
        expect(remove(game, 0, 'a1')).toBe(true);
        expect(game.board[ptOf('a1')]).toBe(0);
        expect(game.step()).toBe('act');
        expect(game.current).toBe(1);
        expect(game.countsOf(1).total).toBe(1); // 3つ → 1つ
    });

    it('先が空きでなければ跳べない。連続して跳ぶことはない', () => {
        const game = setPosition(newGame([false, false]), { c3: 1, d3: 2, e3: 2, e5: 2, a1: 2 }, { hand: [0, 0] });
        expect(move(game, 0, 'c3', 'e3')).toBe(false);
        // 跳んだ先で、さらに跳べる並びでも、番は終わる（跳んだあとのボーナスのあと、相手の番）
        const chain = setPosition(newGame([false, false]), { a3: 1, b3: 2, d3: 2, f1: 2 }, { hand: [0, 0] });
        expect(move(chain, 0, 'a3', 'c3')).toBe(true);
        expect(chain.step()).toBe('remove');
        expect(remove(chain, 0, 'f1')).toBe(true);
        expect(chain.current).toBe(1);
        expect(chain.board[ptOf('d3')]).toBe(2); // d3 は跳び越されていない
    });

    it('盤の上にほかの相手の駒がなければ、相手の手持ちから1つ取る（自動）', () => {
        const game = setPosition(newGame([false, false]), { c3: 1, d3: 2, a5: 1 }, { hand: [2, 3] });
        expect(move(game, 0, 'c3', 'e3')).toBe(true);
        expect(game.step()).toBe('act');
        expect(game.hand).toEqual([2, 2]);
        expect(game.current).toBe(1);
        expect(game.countsOf(1).total).toBe(2);
        expect(game.events.map(e => e.type)).toEqual(['move', 'removeHand']);
        expect(game.logs.at(-1)).toContain('手持ちから');
    });

    it('盤の上にも手持ちにも残りがなければ、跳び越した1つだけ。それで相手の駒がなくなれば勝ち', () => {
        const game = setPosition(newGame([false, false]), { c3: 1, d3: 2 }, { hand: [0, 0] });
        expect(move(game, 0, 'c3', 'e3')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.reason).toBe('pieces');
    });

    it('ボーナスで取っても、相手の駒がなくなれば勝ち。手持ちがあれば続く', () => {
        const win = setPosition(newGame([false, false]), { c3: 1, d3: 2, a1: 2 }, { hand: [0, 0] });
        move(win, 0, 'c3', 'e3');
        expect(remove(win, 0, 'a1')).toBe(true);
        expect(win.isOver()).toBe(true);
        expect(win.winner).toBe(0);
        const go = setPosition(newGame([false, false]), { c3: 1, d3: 2, a1: 2 }, { hand: [0, 1] });
        move(go, 0, 'c3', 'e3');
        remove(go, 0, 'a1');
        expect(go.isOver()).toBe(false);
        expect(go.countsOf(1)).toEqual({ on: 0, hand: 1, total: 1 });
    });

    it('相手の手持ちは、盤の上にほかの駒があるうちは取れない', () => {
        const game = setPosition(newGame([false, false]), { c3: 1, d3: 2, a1: 2 }, { hand: [0, 5] });
        move(game, 0, 'c3', 'e3');
        expect(game.step()).toBe('remove');
        remove(game, 0, 'a1');
        expect(game.hand).toEqual([0, 5]);
    });
});

describe('勝ち・引き分け', () => {
    it('相手の番で、手持ちがなく、動かせる駒がなければ、動けないほうの負け', () => {
        // 黒 a5 b5 a4 は、白に囲まれて歩けず、跳べる先も埋まっている。白が動かすと黒の番で終わる
        const game = setPosition(newGame([false, false]), { a5: 2, b5: 2, a4: 2, c5: 1, d5: 1, b4: 1, c4: 1, b3: 1, a3: 1, a2: 1, f1: 1 }, { hand: [0, 0] });
        expect(move(game, 0, 'f1', 'f2')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.reason).toBe('blocked');
    });

    it('手持ちが残っていれば、盤で動けなくても、置けるので負けではない', () => {
        const game = setPosition(newGame([false, false]), { a5: 2, b5: 2, a4: 2, c5: 1, d5: 1, b4: 1, c4: 1, b3: 1, a3: 1, a2: 1, f1: 1 }, { hand: [0, 1] });
        expect(move(game, 0, 'f1', 'f2')).toBe(true);
        expect(game.isOver()).toBe(false);
        expect(game.legal().place.length).toBeGreaterThan(0);
    });

    it('同じ局面（盤・手持ち・手番）が3回出たら、引き分け', () => {
        const game = setPosition(newGame([false, false]), { a5: 1, f1: 2 }, { hand: [0, 0] });
        const cycle = [[0, 'a5', 'a4'], [1, 'f1', 'f2'], [0, 'a4', 'a5'], [1, 'f2', 'f1']];
        let n = 0;
        while (!game.isOver() && n < 40) {
            const [seat, from, to] = cycle[n % 4];
            expect(move(game, seat, from, to)).toBe(true);
            n++;
        }
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBeNull();
        expect(game.reason).toBe('repeat');
    });

    it(`駒を取らず、置かずに ${MAX_QUIET} 手続いたら、引き分け`, () => {
        const game = setPosition(newGame([false, false]), { a5: 1, f1: 2 }, { hand: [0, 0] });
        game.quiet = MAX_QUIET - 1;
        expect(move(game, 0, 'a5', 'a4')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('limit');
    });

    it('置いたり取ったりすると、引き分けの数え直しになる', () => {
        const game = setPosition(newGame([false, false]), { a5: 1, f1: 2 }, { hand: [1, 0] });
        game.quiet = 30;
        expect(place(game, 0, 'c3')).toBe(true);
        expect(game.quiet).toBe(0);
    });

    it('終わったあとは操作できない', () => {
        const game = setPosition(newGame([false, false]), { c3: 1, d3: 2 }, { hand: [0, 0] });
        move(game, 0, 'c3', 'e3');
        expect(game.isOver()).toBe(true);
        expect(game.applyCommand(1, { type: 'place', pt: 0 })).toBe(false);
        expect(game.actors()).toEqual([]);
        expect(game.step()).toBeNull();
    });
});

describe('ビュー', () => {
    it('盤・手持ち・合法手を持ち、ビューを書き換えてもゲームは変わらない', () => {
        const game = setPosition(newGame([false, false]), { a5: 1, b5: 1, a1: 2, b1: 2, c1: 2, e3: 2 }, { hand: [8, 7] });
        const view = createGameView(game, 0);
        expect(view.step).toBe('act');
        expect(view.hands).toEqual([8, 7]);
        expect(view.totals).toEqual([10, 11]);
        expect(view.legal.place).toContain(ptOf('c5'));
        expect(view.legal.moves.length).toBeGreaterThan(0);
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 1).myTurn).toBe(false);
        view.board[ptOf('f1')] = 1;
        view.legal.place.length = 0;
        expect(game.board[ptOf('f1')]).toBe(0);
        expect(game.legal().place.length).toBeGreaterThan(0);
    });

    it('ボーナスの段階のビューは、取れる駒を出す', () => {
        const game = setPosition(newGame([false, false]), { c3: 1, d3: 2, a1: 2, b1: 2, e5: 2, f3: 2 }, { hand: [0, 0] });
        move(game, 0, 'c3', 'e3');
        const view = createGameView(game, 0);
        expect(view.step).toBe('remove');
        expect(view.legal.remove).toHaveLength(4);
        expect(view.legal.moves).toEqual([]);
        expect(view.legal.place).toEqual([]);
    });
});

describe('記録からの再現', () => {
    it('CPU どうしの試合を、記録から同じ状態に再現できる', () => {
        [2, 7].forEach(seed => {
            const game = new Game(players([true, true], 'easy'), { firstSeat: seed % 2 });
            let steps = 0;
            while (!game.isOver() && steps++ < 900) runCpuStep(game);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const copy = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(copy)).toBe(snapshot(game));
            expect(copy.winner).toBe(game.winner);
        });
    });

    it('先手の席を変えると、白の席が変わる', () => {
        const game = new Game(players([false, false]), { firstSeat: 1 });
        expect(game.current).toBe(1);
        expect(game.seatColor(1)).toBe(1);
        expect(place(game, 1, 'a5')).toBe(true);
        expect(game.board[ptOf('a5')]).toBe(1);
        expect(game.current).toBe(0);
    });

    it('再現できない記録は、例外にする', () => {
        expect(() => Game.replay(players([false, false]), {}, [{ playerId: 1, command: { type: 'place', pt: 0 } }])).toThrow();
    });
});
