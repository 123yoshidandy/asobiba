import { describe, it, expect } from 'vitest';
import Game, { MAX_QUIET } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { ptOf, ptName, PIECES } from '../public/js/rules.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { newGame, setPosition, place, move, remove, snapshot, players } from './helpers.js';

describe('置く段階', () => {
    it('白が先手。交互に空いているマスへ置き、手持ちが減る', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.step()).toBe('place');
        expect(game.hand).toEqual([PIECES, PIECES]);
        expect(place(game, 0, 'a5')).toBe(true);
        expect(game.hand).toEqual([PIECES - 1, PIECES]);
        expect(game.current).toBe(1);
        expect(place(game, 1, 'a5')).toBe(false); // 埋まっている
        expect(game.lastError).toBeTruthy();
        expect(place(game, 1, 'f1')).toBe(true);
        expect(game.board[ptOf('a5')]).toBe(1);
        expect(game.board[ptOf('f1')]).toBe(2);
    });

    it('置く段階では動かせない。違う番の人・正しくない操作は断り、状態を変えない', () => {
        const game = newGame([false, false]);
        place(game, 0, 'a5');
        const before = snapshot(game);
        expect(move(game, 1, 'a5', 'b5')).toBe(false);
        expect(place(game, 0, 'd3')).toBe(false); // 相手の番
        [null, 'place', { type: 'pass' }, { type: 'place', pt: 99 }, { type: 'place', pt: 'a5' }, { type: 'remove', pt: ptOf('a5') }].forEach(command => {
            expect(game.applyCommand(1, command)).toBe(false);
        });
        expect(snapshot(game)).toBe(before);
    });

    it('縦か横に4つ以上並ぶマスには置けない。3つ並びは置けるが、置く間は取れない', () => {
        const game = setPosition(newGame([false, false]), { a3: 1, b3: 1, c3: 1, a1: 2, f5: 2 }, { hand: [5, 5] });
        // 白の番。d3 に置くと、横に4つ
        expect(place(game, 0, 'd3')).toBe(false);
        expect(game.lastError).toContain('4つ');
        expect(game.legal().place.map(m => ptName(m.pt))).not.toContain('d3');
        const before = snapshot(game);
        expect(place(game, 0, 'd3')).toBe(false);
        expect(snapshot(game)).toBe(before);
        // すでに3つ並んでいる所に、別の3つ並びを作っても、取る段階にはならない
        const three = setPosition(newGame([false, false]), { a5: 1, b5: 1, a1: 2, f5: 2 }, { hand: [5, 5] });
        expect(place(three, 0, 'c5')).toBe(true);
        expect(three.step()).toBe('place');
        expect(three.current).toBe(1);
        expect(three.events.at(-1).three).toBe(true);
    });

    it('どこに置いても4つ以上になるときだけは、空きのどこへでも置ける', () => {
        const named = {};
        for (const name of ['a5', 'b5', 'c5', 'd5', 'e5']) named[name] = 1;
        for (let r = 1; r <= 4; r++) for (const c of 'abcdef') named[`${c}${r}`] = 2;
        const game = setPosition(newGame([false, false]), named, { hand: [1, 1] });
        // 空きは f5 だけ。置くと上の行が6つ並ぶが、ほかに置く所がない
        expect(game.legal().place.map(m => ptName(m.pt))).toEqual(['f5']);
        expect(place(game, 0, 'f5')).toBe(true);
    });

    it('24回置くと、先手から動かす段階になる。置く間に駒は取れない', () => {
        const game = newGame([false, false]);
        for (let i = 0; i < PIECES * 2; i++) {
            const choice = game.legal().place[0];
            expect(game.applyCommand(i % 2, { type: 'place', pt: choice.pt }), `${i}`).toBe(true);
            expect(game.mustRemove).toBe(false);
        }
        expect(game.hand).toEqual([0, 0]);
        expect(game.board.filter(Boolean)).toHaveLength(PIECES * 2);
        // 先手が動かせなければ、ここで負けになる
        expect(game.phase === 'move' || game.reason === 'blocked').toBe(true);
        if (game.phase === 'move') expect(game.current).toBe(game.firstSeat);
    });
});

describe('動かして取る', () => {
    it('動かして、ちょうど3つ並んだら、同じ人が取る段階になり、取ったら相手の番になる', () => {
        const game = setPosition(newGame([false, false]), { b3: 1, c3: 1, d4: 1, a1: 2, e5: 2, f3: 2, b1: 2 });
        expect(move(game, 0, 'd4', 'd3')).toBe(true);
        expect(game.step()).toBe('remove');
        expect(game.current).toBe(0);
        expect(game.events.at(-1).capture).toBe(true);
        expect(move(game, 0, 'b3', 'b4')).toBe(false); // 先に取る
        expect(game.lastError).toContain('取る');
        expect(game.legal().remove).toHaveLength(4);
        expect(remove(game, 0, 'f3')).toBe(true);
        expect(game.board[ptOf('f3')]).toBe(0);
        expect(game.current).toBe(1);
        expect(game.step()).toBe('move');
        expect(game.countsOf(1).total).toBe(3);
        expect(game.isOver()).toBe(false);
    });

    it('取る駒は、相手の駒ならどれでもよい（並びの中の駒も）。自分の駒・空きは選べない', () => {
        const game = setPosition(newGame([false, false]), { b3: 1, c3: 1, d4: 1, a1: 2, b1: 2, c1: 2, e5: 2 });
        move(game, 0, 'd4', 'd3');
        expect(remove(game, 0, 'b3')).toBe(false); // 自分の駒
        expect(remove(game, 0, 'a2')).toBe(false); // 空き
        expect(game.legal().remove).toHaveLength(4);
        expect(remove(game, 0, 'b1')).toBe(true); // 相手の並びの中の駒
        expect(game.isOver()).toBe(false);
        expect(game.current).toBe(1);
    });

    it('4つ以上の並びができる動きは指せるが、取れない', () => {
        const game = setPosition(newGame([false, false]), { b3: 1, c3: 1, d3: 1, e4: 1, a1: 2, f5: 2, a5: 2 });
        expect(move(game, 0, 'e4', 'e3')).toBe(true);
        expect(game.step()).toBe('move');
        expect(game.current).toBe(1);
        expect(game.events.at(-1).capture).toBe(false);
        expect(game.countsOf(1).total).toBe(3);
    });

    it('並びを崩して作り直すと、また取れる', () => {
        const game = setPosition(newGame([false, false]), { b3: 1, c3: 1, d3: 1, a1: 2, f5: 2, e1: 2, b1: 2 });
        // 白が d3 を d4 へ。黒が動く。白が d4 を d3 へ戻すと、また3つ
        expect(move(game, 0, 'd3', 'd4')).toBe(true);
        expect(move(game, 1, 'a1', 'a2')).toBe(true);
        expect(move(game, 0, 'd4', 'd3')).toBe(true);
        expect(game.step()).toBe('remove');
        expect(remove(game, 0, 'e1')).toBe(true);
    });

    it('まだ置く駒が残っていると動かせない。隣でないマス・自分の駒でないものも断る', () => {
        const game = setPosition(newGame([false, false]), { d3: 1, a1: 2, b4: 1, f2: 2 }, { hand: [1, 1] });
        expect(move(game, 0, 'd3', 'e3')).toBe(false);
        const moving = setPosition(newGame([false, false]), { d3: 1, a1: 2, b4: 1, f2: 2, a2: 2, e5: 1, c1: 2 });
        expect(move(moving, 0, 'd3', 'e4')).toBe(false); // ななめ
        expect(move(moving, 0, 'd3', 'f3')).toBe(false); // 2マス
        expect(move(moving, 0, 'a1', 'b1')).toBe(false); // 相手の駒
        expect(move(moving, 0, 'b4', 'a4')).toBe(true);
        expect(place(moving, 1, 'a5')).toBe(false); // 手持ちがない
    });
});

describe('勝ち負けと引き分け', () => {
    it('相手の駒が2つになったら勝ち', () => {
        const game = setPosition(newGame([false, false]), { b3: 1, c3: 1, d4: 1, a1: 2, e5: 2, f3: 2 });
        move(game, 0, 'd4', 'd3');
        remove(game, 0, 'a1');
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.reason).toBe('pieces');
        expect(game.actors()).toEqual([]);
        expect(move(game, 1, 'e5', 'e4')).toBe(false);
    });

    it('自分の番で動かせる駒がなくなったら負け', () => {
        const game = setPosition(newGame([false, false]), { a5: 2, b5: 2, a4: 2, c5: 1, b4: 1, a2: 1, d1: 1 });
        // 白が a2 を a3 へ動かすと、黒の3つはどれも動けない
        expect(move(game, 0, 'a2', 'a3')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.reason).toBe('blocked');
    });

    it('同じ局面が3回出たら引き分け', () => {
        const game = setPosition(newGame([false, false]), { a5: 1, f5: 1, c3: 1, e2: 1, a1: 2, f1: 2, b4: 2, d2: 2 });
        const cycle = [[0, 'a5', 'b5'], [1, 'f1', 'e1'], [0, 'b5', 'a5'], [1, 'e1', 'f1']];
        for (let lap = 0; lap < 3 && !game.isOver(); lap++) cycle.forEach(([seat, from, to]) => { if (!game.isOver()) expect(move(game, seat, from, to)).toBe(true); });
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBeNull();
        expect(game.reason).toBe('repeat');
    });

    it(`駒を取らないまま ${MAX_QUIET} 手続いたら引き分け。取ると数え直す`, () => {
        const game = setPosition(newGame([false, false]), { a5: 1, f5: 1, c3: 1, e2: 1, a1: 2, f1: 2, b4: 2, d2: 2 });
        game.quiet = MAX_QUIET - 1;
        expect(move(game, 0, 'a5', 'b5')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('limit');
        const other = setPosition(newGame([false, false]), { b3: 1, c3: 1, d4: 1, a1: 2, e5: 2, f3: 2, a5: 2 });
        other.quiet = MAX_QUIET - 1;
        move(other, 0, 'd4', 'd3');
        remove(other, 0, 'a5');
        expect(other.quiet).toBe(0);
        expect(other.isOver()).toBe(false);
    });
});

describe('ビュー', () => {
    it('盤・手持ち・合法手・3つの並びを持ち、ビューを書き換えてもゲームは変わらない', () => {
        const game = setPosition(newGame([false, false]), { a5: 1, b5: 1, a1: 2, b1: 2, c1: 2, e3: 2 }, { hand: [8, 7] });
        const view = createGameView(game, 0);
        expect(view.step).toBe('place');
        expect(view.hands).toEqual([8, 7]);
        expect(view.totals).toEqual([10, 11]);
        expect(view.legal.place.find(m => m.pt === ptOf('c5')).three).toBe(true);
        expect(view.legal.place.find(m => m.pt === ptOf('f2')).three).toBe(false);
        expect(view.lines).toHaveLength(1); // 黒の a1 b1 c1
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 1).myTurn).toBe(false);
        view.board[ptOf('f1')] = 1;
        view.legal.place.length = 0;
        expect(game.board[ptOf('f1')]).toBe(0);
        expect(game.legal().place.length).toBeGreaterThan(0);
    });

    it('取る段階のビューは、取れる駒を出す', () => {
        const game = setPosition(newGame([false, false]), { b3: 1, c3: 1, d4: 1, a1: 2, b1: 2, e5: 2, f3: 2 });
        move(game, 0, 'd4', 'd3');
        const view = createGameView(game, 0);
        expect(view.step).toBe('remove');
        expect(view.legal.remove).toHaveLength(4);
        expect(view.legal.moves).toEqual([]);
    });
});

describe('記録からの再現', () => {
    it('CPU どうしの試合を、記録から同じ状態に再現できる', () => {
        [2, 7].forEach(seed => {
            const game = new Game(players([true, true], 'easy'), { firstSeat: seed % 2 });
            let steps = 0;
            while (!game.isOver() && steps++ < 600) runCpuStep(game);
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
