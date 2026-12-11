import { describe, it, expect } from 'vitest';
import Game, { MAX_MOVE_TURNS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { ptOf, ptName, PIECES } from '../public/js/rules.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { newGame, setPosition, place, move, snapshot, players } from './helpers.js';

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
        expect(place(game, 1, 'e1')).toBe(true);
        expect(game.board[ptOf('a5')]).toBe(1);
        expect(game.board[ptOf('e1')]).toBe(2);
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

    it('8回置くと、先手から動かす段階になる。盤に残る駒は各自4個', () => {
        const game = newGame([false, false]);
        // 勝ちが出ない置き方：端のマスを順に
        ['a5', 'e5', 'a3', 'e3', 'c5', 'c1', 'a1', 'e1'].forEach((name, i) => expect(place(game, i % 2, name), name).toBe(true));
        expect(game.hand).toEqual([0, 0]);
        expect(game.board.filter(Boolean)).toHaveLength(PIECES * 2);
        expect(game.isOver()).toBe(false);
        expect(game.phase).toBe('move');
        expect(game.step()).toBe('move');
        expect(game.current).toBe(game.firstSeat);
        expect(place(game, 0, 'b2')).toBe(false); // もう置けない
    });

    it('置く段階でも、4つ目で勝ちの並びができたら勝ち', () => {
        const game = newGame([false, false]);
        ['a5', 'a1', 'b5', 'e1', 'c5', 'e3'].forEach((name, i) => expect(place(game, i % 2, name)).toBe(true));
        expect(place(game, 0, 'd5')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.reason).toBe('line');
        expect(game.winCells).toEqual([ptOf('a5'), ptOf('b5'), ptOf('c5'), ptOf('d5')]);
    });
});

describe('動かす', () => {
    it('隣（ななめを含む8方向）の空きマスへ1マス動かす。動かしたら相手の番', () => {
        const game = setPosition(newGame([false, false]), { b3: 1, e5: 1, a1: 1, e1: 1, a5: 2, d5: 2, c1: 2, d1: 2 });
        expect(move(game, 0, 'b3', 'c4')).toBe(true); // ななめ
        expect(game.current).toBe(1);
        expect(game.board[ptOf('b3')]).toBe(0);
        expect(game.board[ptOf('c4')]).toBe(1);
        expect(game.lastMove).toMatchObject({ type: 'move', from: ptOf('b3'), to: ptOf('c4') });
    });

    it('2マス先・埋まったマス・相手の駒・空きの駒は断る。状態は変わらない', () => {
        const game = setPosition(newGame([false, false]), { b3: 1, e5: 1, a1: 1, e1: 1, a5: 2, d5: 2, c1: 2, d1: 2 });
        const before = snapshot(game);
        expect(move(game, 0, 'b3', 'd3')).toBe(false); // 2マス
        expect(move(game, 0, 'e5', 'd5')).toBe(false); // 埋まっている
        expect(move(game, 0, 'a5', 'a4')).toBe(false); // 相手の駒
        expect(move(game, 0, 'c3', 'c4')).toBe(false); // 空き
        expect(place(game, 0, 'c3')).toBe(false);       // 手持ちがない
        expect(snapshot(game)).toBe(before);
    });
});

describe('勝ち負けと引き分け', () => {
    it('動かして、4つが横に並んだら勝ち（一直線）', () => {
        const game = setPosition(newGame([false, false]), { a5: 1, b5: 1, c5: 1, d4: 1, a1: 2, e1: 2, c1: 2, e3: 2 });
        expect(game.isOver()).toBe(false);
        expect(move(game, 0, 'd4', 'd5')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.reason).toBe('line');
        expect(game.winKind).toBe('line');
        expect(game.actors()).toEqual([]);
        expect(move(game, 1, 'e3', 'e4')).toBe(false);
    });

    it('縦・ななめでも勝てる', () => {
        const v = setPosition(newGame([false, false]), { b5: 1, b4: 1, b3: 1, c2: 1, a1: 2, e1: 2, e3: 2, e5: 2 });
        expect(move(v, 0, 'c2', 'b2')).toBe(true);
        expect(v.winner).toBe(0);
        const d = setPosition(newGame([false, false]), { a5: 1, b4: 1, c3: 1, e2: 1, a1: 2, e1: 2, e3: 2, e5: 2 });
        expect(move(d, 0, 'e2', 'd2')).toBe(true);
        expect(d.winner).toBe(0);
        expect(d.winCells).toEqual([ptOf('a5'), ptOf('b4'), ptOf('c3'), ptOf('d2')]);
    });

    it('2×2の正方形でも勝てる（黒の勝ち）', () => {
        const game = setPosition(newGame([false, false]), { a5: 1, e5: 1, a1: 1, e1: 1, c3: 2, d3: 2, c2: 2, d1: 2 }, { current: 1 });
        expect(move(game, 1, 'd1', 'd2')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(1);
        expect(game.reason).toBe('square');
        expect(game.winKind).toBe('square');
        expect([...game.winCells].sort((x, y) => x - y)).toEqual([ptOf('c3'), ptOf('d3'), ptOf('c2'), ptOf('d2')].sort((x, y) => x - y));
    });

    it('相手の4つ目をふさげば、勝ちにならない', () => {
        const game = setPosition(newGame([false, false]), { a5: 1, b5: 1, c5: 1, d4: 1, d5: 2, a1: 2, e1: 2, e3: 2 });
        expect(move(game, 0, 'd4', 'e5')).toBe(true);
        expect(game.isOver()).toBe(false);
    });

    it('同じ局面（手番も同じ）が3回出たら引き分け', () => {
        const game = setPosition(newGame([false, false]), { a5: 1, e5: 1, c3: 1, e2: 1, a1: 2, e1: 2, b4: 2, d2: 2 });
        const cycle = [[0, 'a5', 'a4'], [1, 'e1', 'd1'], [0, 'a4', 'a5'], [1, 'd1', 'e1']];
        for (let lap = 0; lap < 3 && !game.isOver(); lap++) cycle.forEach(([seat, from, to]) => { if (!game.isOver()) expect(move(game, seat, from, to)).toBe(true); });
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBeNull();
        expect(game.reason).toBe('repeat');
    });

    it(`動かす手が ${MAX_MOVE_TURNS} 番続いたら引き分け`, () => {
        const game = setPosition(newGame([false, false]), { a5: 1, e5: 1, c3: 1, e2: 1, a1: 2, e1: 2, b4: 2, d2: 2 });
        game.moveTurns = MAX_MOVE_TURNS - 1;
        expect(move(game, 0, 'a5', 'a4')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('limit');
        expect(game.winner).toBeNull();
    });
});

describe('ビュー', () => {
    it('盤・手持ち・合法手を持ち、ビューを書き換えてもゲームは変わらない', () => {
        const game = setPosition(newGame([false, false]), { a5: 1, b5: 1, a1: 2, b1: 2, c1: 2 }, { hand: [2, 1] });
        const view = createGameView(game, 0);
        expect(view.step).toBe('place');
        expect(view.hands).toEqual([2, 1]);
        expect(view.totals).toEqual([4, 4]);
        expect(view.legal.place).toHaveLength(20);
        expect(view.legal.moves).toEqual([]);
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 1).myTurn).toBe(false);
        expect(view.winCells).toEqual([]);
        view.board[ptOf('e1')] = 1;
        view.legal.place.length = 0;
        expect(game.board[ptOf('e1')]).toBe(0);
        expect(game.legal().place.length).toBeGreaterThan(0);
    });

    it('終わったら、勝ちの並びを出す', () => {
        const game = setPosition(newGame([false, false]), { a5: 1, b5: 1, c5: 1, d4: 1, a1: 2, e1: 2, c1: 2, e3: 2 });
        move(game, 0, 'd4', 'd5');
        const view = createGameView(game, 1);
        expect(view.over).toBe(true);
        expect(view.winCells).toHaveLength(4);
        expect(view.winKind).toBe('line');
        expect(view.step).toBeNull();
        expect(ptName(view.winCells[0])).toBe('a5');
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
