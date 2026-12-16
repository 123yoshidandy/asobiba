import { describe, it, expect } from 'vitest';
import Game, { MAX_MOVE_TURNS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { ptOf, ptName, CENTER, CELLS, PIECES, NEIGHBORS } from '../public/js/rules.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { newGame, setPosition, place, move, snapshot, players } from './helpers.js';

// 中央以外の24マスを、交互に置く順（先手が1つ目）に並べて置く。whites は先手のマス、blacks は後手のマス
function placeAll(game, whites, blacks) {
    for (let i = 0; i < PIECES; i++) {
        expect(place(game, game.firstSeat, ptName(whites[i])), `白 ${i}`).toBe(true);
        expect(place(game, 1 - game.firstSeat, ptName(blacks[i])), `黒 ${i}`).toBe(true);
    }
}
const allCells = Array.from({ length: CELLS }, (_, pt) => pt).filter(pt => pt !== CENTER);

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

    it('中央には置けない', () => {
        const game = newGame([false, false]);
        const before = snapshot(game);
        expect(place(game, 0, 'c3')).toBe(false);
        expect(game.lastError).toContain('中央');
        expect(snapshot(game)).toBe(before);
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

    it('24回置くと、中央だけが空き、先手（最後に置いた側の相手）から動かす段階になる', () => {
        const game = newGame([false, false]);
        const sides = new Set(NEIGHBORS[CENTER]);
        // 先手が中央の隣を1つ持つ置き方（先手が動かせる）
        const whites = [...sides].slice(0, 1).concat(allCells.filter(pt => !sides.has(pt)).slice(0, PIECES - 1));
        const blacks = allCells.filter(pt => !whites.includes(pt));
        placeAll(game, whites, blacks);
        expect(game.hand).toEqual([0, 0]);
        expect(game.board.filter(Boolean)).toHaveLength(PIECES * 2);
        expect(game.board[CENTER]).toBe(0);
        expect(game.isOver()).toBe(false);
        expect(game.phase).toBe('move');
        expect(game.step()).toBe('move');
        expect(game.current).toBe(game.firstSeat);
        expect(place(game, 0, 'b2')).toBe(false); // もう置けない
        // 先手が動かせるのは、中央の隣の駒だけ（中央へ）
        expect(game.legal().moves).toEqual([{ from: whites[0], to: CENTER }]);
    });

    it('先手の駒が中央の隣になく動かせないときは、先手が後手の駒を1つ取り除いてから動かす', () => {
        const game = newGame([false, false]);
        const sides = [...NEIGHBORS[CENTER]];
        const blacks = sides.concat(allCells.filter(pt => !sides.includes(pt)).slice(0, PIECES - sides.length));
        const whites = allCells.filter(pt => !blacks.includes(pt));
        placeAll(game, whites, blacks);
        expect(game.phase).toBe('move');
        expect(game.current).toBe(game.firstSeat);
        expect(game.step()).toBe('remove');
        const options = game.legal().remove.map(m => m.pt);
        expect(options.length).toBeGreaterThan(0);
        options.forEach(pt => expect(game.board[pt] === 2 && NEIGHBORS[pt].some(q => game.board[q] === 1)).toBe(true)); // 白の駒の隣の黒の駒
        options.forEach(pt => expect(game.board[pt]).toBe(2));                    // 取り除けるのは黒の駒だけ
        expect(game.legal().moves).toEqual([]);
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'move', from: whites[0], to: CENTER })).toBe(false);
        expect(game.applyCommand(game.firstSeat, { type: 'remove', pt: CENTER })).toBe(false); // 空き
        expect(game.applyCommand(game.firstSeat, { type: 'remove', pt: whites[0] })).toBe(false); // 自分の駒
        expect(snapshot(game)).toBe(before);
        expect(game.applyCommand(game.firstSeat, { type: 'remove', pt: options[0] })).toBe(true);
        expect(game.board[options[0]]).toBe(0);
        expect(game.current).toBe(game.firstSeat);   // そのあとも、同じ人の番
        expect(game.step()).toBe('move');
        expect(game.captures[game.firstSeat]).toBe(1);
        expect(game.logs.at(-1)).toContain('取り除く');
    });
});

describe('動かす', () => {
    const base = { b3: 1, e5: 1, a1: 1, e1: 1, a5: 2, d5: 2, c1: 2, d1: 2 };

    it('縦か横の隣の空きマスへ1マス動かす。動かしたら相手の番', () => {
        const game = setPosition(newGame([false, false]), base);
        expect(move(game, 0, 'b3', 'b4')).toBe(true);
        expect(game.current).toBe(1);
        expect(game.board[ptOf('b3')]).toBe(0);
        expect(game.board[ptOf('b4')]).toBe(1);
        expect(game.lastMove).toMatchObject({ type: 'move', from: ptOf('b3'), to: ptOf('b4'), captured: [] });
    });

    it('ななめ・2マス先・埋まったマス・相手の駒・空きの駒は断る。状態は変わらない', () => {
        const game = setPosition(newGame([false, false]), base);
        const before = snapshot(game);
        expect(move(game, 0, 'b3', 'c4')).toBe(false); // ななめ
        expect(move(game, 0, 'b3', 'd3')).toBe(false); // 2マス
        expect(move(game, 0, 'e5', 'd5')).toBe(false); // 埋まっている
        expect(move(game, 0, 'a5', 'a4')).toBe(false); // 相手の駒
        expect(move(game, 0, 'c3', 'c4')).toBe(false); // 空き
        expect(place(game, 0, 'c3')).toBe(false);       // 手持ちがない
        expect(snapshot(game)).toBe(before);
    });
});

describe('取る', () => {
    it('動かした駒と自分の駒で相手の駒をはさむと、取れる。取った駒は盤から消える', () => {
        const game = setPosition(newGame([false, false]), { a3: 1, b3: 2, c2: 1, e5: 2, e1: 2 });
        expect(move(game, 0, 'c2', 'c3')).toBe(true);
        expect(game.board[ptOf('b3')]).toBe(0);
        expect(game.captures).toEqual([1, 0]);
        expect(game.lastMove.captured).toEqual([ptOf('b3')]);
        expect(game.events.at(-1)).toMatchObject({ type: 'move', captured: [ptOf('b3')] });
        expect(game.current).toBe(1); // 続けて取れる手がないので、相手の番
        expect(game.logs.at(-1)).toContain('b3を取る');
    });

    it('いくつかの向きを同時に取れる', () => {
        const game = setPosition(newGame([false, false]), { a3: 1, b3: 2, c5: 1, c4: 2, c2: 1, e1: 2 });
        expect(move(game, 0, 'c2', 'c3')).toBe(true);
        expect(game.board[ptOf('b3')]).toBe(0);
        expect(game.board[ptOf('c4')]).toBe(0);
        expect(game.captures[0]).toBe(2);
    });

    it('相手の2つの駒の間に自分から動いて入っても、取られない', () => {
        const game = setPosition(newGame([false, false]), { b3: 2, d3: 2, c2: 1, e1: 1 });
        expect(move(game, 0, 'c2', 'c3')).toBe(true);
        expect(game.board[ptOf('c3')]).toBe(1);
        expect(game.board[ptOf('b3')]).toBe(2);
        expect(game.board[ptOf('d3')]).toBe(2);
    });

    it('取ったら、同じ駒で取れるあいだは続けて動かす（取れる手だけ）', () => {
        const game = setPosition(newGame([false, false]), { a3: 1, b3: 2, c2: 1, d4: 2, d5: 1, e1: 2, a1: 1 });
        expect(move(game, 0, 'c2', 'c3')).toBe(true);
        expect(game.chain).toBe(ptOf('c3'));
        expect(game.current).toBe(0);                         // まだ白の番
        expect(game.legal().moves).toEqual([{ from: ptOf('c3'), to: ptOf('d3') }]);
        const view = createGameView(game, 0);
        expect(view.chain).toBe(ptOf('c3'));
        expect(view.myTurn).toBe(true);
        const before = snapshot(game);
        expect(move(game, 1, 'e1', 'e2')).toBe(false);        // 相手は動かせない
        expect(move(game, 0, 'a1', 'a2')).toBe(false);        // 別の駒は動かせない
        expect(move(game, 0, 'c3', 'c4')).toBe(false);        // 取れない手は選べない
        expect(game.lastError).toContain('取れる手');
        expect(snapshot(game)).toBe(before);
        expect(move(game, 0, 'c3', 'd3')).toBe(true);
        expect(game.board[ptOf('d4')]).toBe(0);
        expect(game.captures[0]).toBe(2);
        expect(game.chain).toBeNull();
        expect(game.current).toBe(1);
    });

    it('取れなければ、続けずに相手の番', () => {
        const game = setPosition(newGame([false, false]), { a3: 1, b3: 2, c2: 1, e5: 2, e1: 2, a1: 1 });
        move(game, 0, 'c2', 'c3');
        expect(game.chain).toBeNull();
        expect(game.current).toBe(1);
    });
});

describe('勝ち負けと引き分け', () => {
    it('取り除けない操作（動かせるときの取り除き）は断る', () => {
        const game = setPosition(newGame([false, false]), { a3: 1, b3: 2, c2: 1, e1: 2 });
        expect(game.step()).toBe('move');
        expect(game.applyCommand(0, { type: 'remove', pt: ptOf('b3') })).toBe(false);
    });

    it('相手の駒を全部取ったら勝ち', () => {
        const game = setPosition(newGame([false, false]), { a3: 1, b3: 2, c2: 1 });
        expect(move(game, 0, 'c2', 'c3')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.reason).toBe('captured');
        expect(game.actors()).toEqual([]);
        expect(move(game, 1, 'a5', 'a4')).toBe(false);
    });

    it('動かせる駒がなくなった人は、負けにならず、相手の駒を1つ取り除いてから動かす', () => {
        const game = setPosition(newGame([false, false]), { b5: 1, a3: 1, e1: 1, a5: 2 });
        // a5 の黒は、b5 と a4 がふさがれると動けなくなる
        expect(move(game, 0, 'a3', 'a4')).toBe(true);
        expect(game.isOver()).toBe(false);
        expect(game.current).toBe(1);
        expect(game.step()).toBe('remove');
        const view = createGameView(game, 1);
        expect(view.step).toBe('remove');
        expect(view.legal.remove.map(m => m.pt).sort((x, y) => x - y)).toEqual([ptOf('b5'), ptOf('a4')].sort((x, y) => x - y));
        expect(game.applyCommand(1, { type: 'remove', pt: ptOf('a4') })).toBe(true);
        expect(game.board[ptOf('a4')]).toBe(0);
        expect(game.captures).toEqual([0, 1]);
        expect(game.step()).toBe('move');
        expect(move(game, 1, 'a5', 'a4')).toBe(true);
    });

    it('黒の勝ちもある', () => {
        const game = setPosition(newGame([false, false]), { b3: 1, a3: 2, c2: 2 }, { current: 1 });
        expect(move(game, 1, 'c2', 'c3')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(1);
        expect(game.reason).toBe('captured');
        expect(game.captures).toEqual([0, 1]);
    });

    it('同じ局面（手番も同じ）が3回出たら引き分け', () => {
        const game = setPosition(newGame([false, false]), { a5: 1, e5: 1, c3: 1, e2: 1, a1: 2, e1: 2, b4: 2, d2: 2 });
        const cycle = [[0, 'a5', 'a4'], [1, 'e1', 'd1'], [0, 'a4', 'a5'], [1, 'd1', 'e1']];
        game.recordPosition();
        for (let lap = 0; lap < 3 && !game.isOver(); lap++) cycle.forEach(([seat, from, to]) => { if (!game.isOver()) expect(move(game, seat, from, to)).toBe(true); });
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBeNull();
        expect(game.reason).toBe('repeat');
    });

    it(`動かす番が ${MAX_MOVE_TURNS} 番続いたら引き分け`, () => {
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
        expect(view.legal.place).toHaveLength(19);
        expect(view.legal.moves).toEqual([]);
        expect(view.myTurn).toBe(true);
        expect(view.chain).toBeNull();
        expect(createGameView(game, 1).myTurn).toBe(false);
        view.board[ptOf('e1')] = 1;
        view.legal.place.length = 0;
        expect(game.board[ptOf('e1')]).toBe(0);
        expect(game.legal().place.length).toBeGreaterThan(0);
    });

    it('終わったら、手番はなく、勝った席と理由を出す', () => {
        const game = setPosition(newGame([false, false]), { a3: 1, b3: 2, c2: 1 });
        move(game, 0, 'c2', 'c3');
        const view = createGameView(game, 1);
        expect(view.over).toBe(true);
        expect(view.step).toBeNull();
        expect(view.winner).toBe(0);
        expect(view.reason).toBe('captured');
        expect(view.captures).toEqual([1, 0]);
    });
});

describe('記録からの再現', () => {
    it('CPU どうしの試合を、記録から同じ状態に再現できる', () => {
        [2, 7].forEach(seed => {
            const game = new Game(players([true, true], 'easy'), { firstSeat: seed % 2 });
            let steps = 0;
            while (!game.isOver() && steps++ < 1500) runCpuStep(game);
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
