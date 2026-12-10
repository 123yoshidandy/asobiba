import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { CENTER, CELLS, BLACK, WHITE, cellOf, capturesAt, lineThrough } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { newGame, playSquares, gameFrom, sq, snapshot } from './helpers.js';

const place = (game, s) => game.applyCommand(game.current, { type: 'place', sq: s });

describe('進行', () => {
    it('2人で遊び、黒（先手）から始まる。黒の席は firstSeat で決まる', () => {
        expect(() => new Game([{ name: 'a' }])).toThrow();
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.seatColor(0)).toBe(BLACK);
        const second = newGame([false, false], { firstSeat: 1 });
        expect(second.current).toBe(1);
        expect(second.seatColor(1)).toBe(BLACK);
        expect(second.seatColor(0)).toBe(WHITE);
    });

    it('交互に置き、置いた石が盤に載る。手番でない席・置けるマス以外・知らない操作は断り、状態を変えない', () => {
        const game = newGame([false, false]);
        const before = snapshot(game);
        expect(game.applyCommand(1, { type: 'place', sq: 5 })).toBe(false);
        [null, 'place', { type: 'pass' }, { type: 'place', sq: -1 }, { type: 'place', sq: CELLS }, { type: 'place', sq: 1.5 }, { type: 'place', sq: '3' }, { type: 'swap' }].forEach(c => {
            expect(game.applyCommand(0, c), JSON.stringify(c)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
        expect(place(game, CENTER)).toBe(true);
        expect(game.board[CENTER]).toBe(BLACK);
        expect(game.current).toBe(1);
        // 石のあるところには置けない
        expect(place(game, CENTER)).toBe(false);
        expect(game.lastError).toContain('石');
    });
});

describe('並べて勝つ', () => {
    it('5つ並んだ瞬間に勝つ。並びのマスが勝ちの印になる', () => {
        const game = gameFrom([[9, 5], [9, 6], [9, 7], [9, 8]], [[3, 3], [3, 5], [5, 3], [5, 5]], { current: 0 });
        expect(place(game, sq([9, 9]))).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.winBy).toBe('line');
        expect(game.winLine).toHaveLength(5);
        expect(place(game, sq([0, 0]))).toBe(false);
        expect(game.moves()).toEqual([]);
    });

    it('6つ以上に伸ばしても勝つ', () => {
        const game = gameFrom([[9, 4], [9, 5], [9, 7], [9, 8], [9, 9]], [[3, 3], [3, 5], [5, 3], [5, 5]], { current: 0 });
        place(game, sq([9, 6]));
        expect(game.winLine).toHaveLength(6);
    });

    it('黒の席が1のとき、席1が黒として並べて勝つ', () => {
        const game = gameFrom([[9, 5], [9, 6], [9, 7], [9, 8]], [[3, 3], [3, 5], [5, 3], [5, 5]], { current: 1, options: { firstSeat: 1 } });
        place(game, sq([9, 9]));
        expect(game.winner).toBe(1);
    });
});

describe('挟んで取る', () => {
    it('挟むと2つが盤から消え、取った組が数えられ、取った石のあとにまた置ける', () => {
        const game = gameFrom([[9, 5]], [[9, 6], [9, 7], [2, 2]], { current: 0 });
        expect(place(game, sq([9, 8]))).toBe(true);
        expect(game.board[sq([9, 6])]).toBe(0);
        expect(game.board[sq([9, 7])]).toBe(0);
        expect(game.pairs).toEqual([1, 0]);
        expect(game.lastMove.captured).toHaveLength(2);
        expect(game.events.at(-1).captured).toHaveLength(2);
        expect(game.logs.at(-1)).toContain('1組を取った');
        // 取られた場所は空き。白（席1）がそこに置ける
        expect(place(game, sq([9, 6]))).toBe(true);
        expect(game.board[sq([9, 6])]).toBe(WHITE);
    });

    it('3つ並びは取れない', () => {
        const game = gameFrom([[9, 5]], [[9, 6], [9, 7], [9, 8], [2, 2]], { current: 0 });
        place(game, sq([9, 9]));
        expect(game.pairs).toEqual([0, 0]);
        expect(game.board[sq([9, 7])]).toBe(WHITE);
    });

    it('自分から挟まれる位置に置いても取られない', () => {
        // 白 [黒を置く] 黒 白：黒の2つが白に挟まれる形になるが、置いたのは黒なので取られない
        const game = gameFrom([[9, 9]], [[9, 7], [9, 10], [2, 2]], { current: 0 });
        expect(place(game, sq([9, 8]))).toBe(true);
        expect(game.board[sq([9, 8])]).toBe(BLACK);
        expect(game.board[sq([9, 9])]).toBe(BLACK);
        expect(game.pairs).toEqual([0, 0]);
        // そのあと、白が別のところに置いても、挟まれていた組は取られたままにならない（すでに両側が白でも、置いた手でしか取れない）
        expect(place(game, sq([2, 3]))).toBe(true);
        expect(game.board[sq([9, 8])]).toBe(BLACK);
    });

    it('1手で2方向の取りは、2組になる', () => {
        const game = gameFrom([[9, 6], [6, 9]], [[9, 7], [9, 8], [8, 9], [7, 9], [1, 1]], { current: 0 });
        place(game, sq([9, 9]));
        expect(game.pairs[0]).toBe(2);
        expect(game.counts().white).toBe(1);
    });

    it('取って5つ並びが崩れる：並びが取られた石を含むなら、取ったあとの盤で判定する（5つに足りなければ勝たない）', () => {
        // 黒 [白 白] 黒を置く。白の4つ並びの一部ではない場合：白の並びが取られる
        const game = gameFrom([[9, 5], [3, 3]], [[9, 6], [9, 7], [10, 6], [11, 6]], { current: 0 });
        place(game, sq([9, 8]));
        expect(game.board[sq([9, 6])]).toBe(0);
        expect(game.isOver()).toBe(false);
    });
});

describe('取って勝つ', () => {
    it('5組目を取った瞬間に勝つ（並びは作っていなくてもよい）', () => {
        const game = gameFrom([[9, 5]], [[9, 6], [9, 7], [2, 2]], { current: 0, pairs: [4, 0] });
        place(game, sq([9, 8]));
        expect(game.pairs[0]).toBe(5);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.winBy).toBe('capture');
        expect(game.winLine).toBeNull();
        expect(game.logs.at(-1)).toContain('5組');
    });

    it('4組では勝たない', () => {
        const game = gameFrom([[9, 5]], [[9, 6], [9, 7], [2, 2]], { current: 0, pairs: [3, 0] });
        place(game, sq([9, 8]));
        expect(game.isOver()).toBe(false);
        expect(game.pairs[0]).toBe(4);
    });
});

describe('先手の制限', () => {
    it('制限ありの1手目は中央だけ。制限なしならどこでもよい', () => {
        const game = newGame([false, false], { restrict: 'tournament' });
        expect(game.moves()).toEqual([CENTER]);
        expect(place(game, sq([0, 0]))).toBe(false);
        expect(game.lastError).toContain('中央');
        expect(place(game, CENTER)).toBe(true);
        expect(newGame([false, false]).moves()).toHaveLength(CELLS);
    });

    it('先手の2手目は中央から3マス以上離れる。後手の1手目は自由', () => {
        const game = newGame([false, false], { restrict: 'tournament' });
        place(game, CENTER);
        expect(game.moves()).toHaveLength(CELLS - 1);
        place(game, sq([9, 10]));
        expect(game.moves().every(s => Math.max(Math.abs(Math.floor(s / 19) - 9), Math.abs((s % 19) - 9)) >= 3)).toBe(true);
        expect(place(game, sq([9, 11]))).toBe(false);
        expect(game.lastError).toContain('3マス');
        expect(place(game, sq([9, 12]))).toBe(true);
        // そのあとは自由
        expect(game.moves().length).toBeGreaterThan(300);
    });

    it('知らない値は制限なしに読み替える', () => {
        expect(newGame([false, false], { restrict: 'x' }).options.restrict).toBe('none');
    });
});

describe('引き分け', () => {
    it('置けるところがなくなったら引き分けで終わる', () => {
        const game = newGame([false, false]);
        // 並びも取りも起きない模様で盤を埋め、取りの起きない1マスだけを空ける
        const fill = (r, c) => ((r * 2 + c) % 5 < 2 ? BLACK : WHITE);
        for (let i = 0; i < CELLS; i++) game.board[i] = fill(Math.floor(i / 19), i % 19);
        const last = game.board.findIndex((_, i) => {
            game.board[i] = 0;
            const none = capturesAt(game.board, i, BLACK).length === 0;
            game.board[i] = fill(Math.floor(i / 19), i % 19);
            return none && fill(Math.floor(i / 19), i % 19) === BLACK && lineThrough(game.board, i, BLACK) === null;
        });
        expect(last).toBeGreaterThanOrEqual(0);
        game.board[last] = 0;
        game.ply = CELLS - 1;
        game.current = 0;
        expect(place(game, last)).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBeNull();
        expect(game.winBy).toBe('draw');
        expect(createGameView(game, 0).winner).toBeNull();
    });
});

describe('記録からの再現', () => {
    it('ランダムな試合を最後まで打ち、記録から同じ状態を再現できる（取りも含む）', () => {
        let captured = 0;
        for (let seed = 1; seed <= 6; seed++) {
            const random = createRandom(seed);
            const game = newGame([false, false], { restrict: seed % 2 ? 'tournament' : 'none' });
            // 中央の近くに集中して置くと、並びと挟みが起きやすい
            for (let step = 0; step < 150 && !game.isOver(); step++) {
                const moves = game.moves().filter(s => Math.abs(Math.floor(s / 19) - 9) <= 3 && Math.abs((s % 19) - 9) <= 3);
                const pool = moves.length ? moves : game.moves();
                game.applyCommand(game.current, { type: 'place', sq: pool[Math.floor(random() * pool.length)] });
            }
            captured += game.pairs[0] + game.pairs[1];
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(again)).toBe(snapshot(game));
        }
        expect(captured).toBeGreaterThan(0);
    });

    it('再現できない記録は例外にする', () => {
        expect(() => Game.replay([{ name: 'a' }, { name: 'b' }], {}, [{ playerId: 1, command: { type: 'place', sq: 5 } }])).toThrow();
    });
});

describe('ビュー', () => {
    it('盤・取った組・置けるマスを渡す。ビューを書き換えてもゲームは変わらない', () => {
        const game = gameFrom([[9, 5]], [[9, 6], [9, 7]], { current: 0, options: { restrict: 'none' } });
        place(game, sq([9, 8]));
        const view = createGameView(game, 1);
        expect(view.pairs).toEqual([1, 0]);
        expect(view.counts).toEqual({ black: 2, white: 0, empty: CELLS - 2 });
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 0).myTurn).toBe(false);
        expect(view.moves).toHaveLength(CELLS - 2);
        expect(view.lastMove.captured).toHaveLength(2);
        view.board[0] = 1;
        view.pairs[0] = 9;
        expect(game.board[0]).toBe(0);
        expect(game.pairs[0]).toBe(1);
        expect(cellOf(0, 0)).toBe(0);
    });
});
