import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { CELLS, RED, BLUE, cellOf, isConnected } from '../public/js/rules.js';
import { newGame, playSquares, snapshot, players, sq } from './helpers.js';

const place = (game, seat, s) => game.applyCommand(seat, { type: 'place', sq: s });

describe('進行', () => {
    it('赤が先手で、交互に置く。置いた石は盤に残る', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.seatColor(0)).toBe(RED);
        expect(place(game, 0, sq([5, 5]))).toBe(true);
        expect(game.current).toBe(1);
        expect(place(game, 1, sq([5, 6]))).toBe(true);
        expect(game.board[sq([5, 5])]).toBe(RED);
        expect(game.board[sq([5, 6])]).toBe(BLUE);
        expect(game.lastMove).toMatchObject({ seat: 1, sq: sq([5, 6]), color: BLUE });
        expect(game.ply).toBe(2);
    });

    it('firstSeat を1にすると、席1が赤で先に打つ', () => {
        const game = new Game(players([false, false]), { firstSeat: 1 });
        expect(game.current).toBe(1);
        expect(game.seatColor(1)).toBe(RED);
        place(game, 1, 0);
        expect(game.board[0]).toBe(RED);
    });

    it('断る操作は状態を変えない', () => {
        const game = newGame([false, false]);
        playSquares(game, [sq([5, 5])]);
        const before = snapshot(game);
        const bad = [[0, { type: 'place', sq: 0 }], [1, { type: 'place', sq: sq([5, 5]) }], [1, { type: 'place', sq: CELLS }], [1, { type: 'place', sq: -1 }],
            [1, { type: 'place', sq: 1.5 }], [1, { type: 'place', sq: '3' }], [1, { type: 'drop', col: 2 }], [1, { type: 'swap' }], [1, null], [1, 'place']];
        bad.forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('石のあるマスには置けない', () => {
        const game = newGame([false, false]);
        playSquares(game, [10]);
        expect(place(game, 1, 10)).toBe(false);
        expect(game.lastError).toBe('そのマスには石があります');
    });

    it('2つの辺をつなぐと勝ちで、つないだマスが残り、そのあとは操作できない', () => {
        const game = newGame([false, false]);
        // 赤は4列目を上から下まで。青は別の列に置いて、つなげさせない
        const moves = [];
        for (let r = 0; r < 11; r++) {
            moves.push(sq([r, 3]));
            if (r < 10) moves.push(sq([r, 8]));
        }
        playSquares(game, moves);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.winLine).toHaveLength(11);
        expect(game.winLine[0]).toBe(sq([0, 3]));
        expect(game.actors()).toEqual([]);
        expect(place(game, 1, 1)).toBe(false);
        expect(game.logs.at(-1)).toContain('勝ち');
    });

    it('青は左右の辺をつなげば勝ち（赤は下の方の1段に並べるだけで、つながらない）', () => {
        const game = newGame([false, false]);
        const seq = [];
        for (let c = 0; c < 11; c++) seq.push(sq([8, c]), sq([4, c]));
        playSquares(game, seq);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(1);
        expect(isConnected(game.board, BLUE)).toBe(true);
        expect(game.winLine).toHaveLength(11);
    });

    it('ランダムな試合は必ずどちらかの勝ちで終わり、置いた数と盤が合う（引き分けはない）', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const random = createRandom(seed);
            const game = newGame([false, false]);
            let steps = 0;
            while (!game.isOver() && steps++ < CELLS) {
                const moves = game.moves();
                expect(place(game, game.current, moves[Math.floor(random() * moves.length)])).toBe(true);
            }
            expect(game.isOver()).toBe(true);
            expect([0, 1]).toContain(game.winner);
            const { red, blue, empty } = game.counts();
            expect(red + blue).toBe(game.ply);
            expect(red + blue + empty).toBe(CELLS);
            expect(isConnected(game.board, game.seatColor(game.winner))).toBe(true);
            expect(isConnected(game.board, game.seatColor(1 - game.winner))).toBe(false);
        }
    });
});

describe('スワップ', () => {
    const swapGame = (extra = {}) => newGame([false, false], { swap: true, ...extra });

    it('ルールがなければ、スワップはできない', () => {
        const game = newGame([false, false]);
        playSquares(game, [sq([5, 5])]);
        expect(game.canSwap()).toBe(false);
        expect(game.applyCommand(1, { type: 'swap' })).toBe(false);
        expect(game.lastError).toBe('このゲームはスワップなしです');
    });

    it('先手の1手目のあとの後手の番だけ、スワップできる', () => {
        const game = swapGame();
        expect(game.canSwap(0)).toBe(false);
        expect(game.applyCommand(0, { type: 'swap' })).toBe(false);
        playSquares(game, [sq([5, 5])]);
        expect(game.canSwap(1)).toBe(true);
        expect(game.canSwap(0)).toBe(false);
        expect(createGameView(game, 1).canSwap).toBe(true);
        // 普通に打ったら、もうスワップできない
        const normal = swapGame();
        playSquares(normal, [sq([5, 5]), sq([4, 4])]);
        expect(normal.canSwap()).toBe(false);
        expect(normal.applyCommand(0, { type: 'swap' })).toBe(false);
    });

    it('スワップすると、2人の色が入れ替わる。1手目の石は残り、元の先手（青）が次に打つ', () => {
        const game = swapGame();
        playSquares(game, [sq([5, 5])]);
        expect(game.applyCommand(1, { type: 'swap' })).toBe(true);
        expect(game.swapped).toBe(true);
        expect(game.redSeat).toBe(1);
        expect(game.seatColor(0)).toBe(BLUE);
        expect(game.seatColor(1)).toBe(RED);
        expect(game.board[sq([5, 5])]).toBe(RED);
        expect(game.current).toBe(0);
        expect(game.ply).toBe(1);
        expect(game.canSwap()).toBe(false);
        // 次に元の先手が青の石を置く。そのあとは赤の席（元の後手）
        expect(place(game, 0, sq([5, 6]))).toBe(true);
        expect(game.board[sq([5, 6])]).toBe(BLUE);
        expect(game.current).toBe(1);
        expect(place(game, 1, sq([4, 5]))).toBe(true);
        expect(game.board[sq([4, 5])]).toBe(RED);
        expect(game.logs.some(l => l.includes('スワップ'))).toBe(true);
    });

    it('スワップしたあと、勝った席は新しい色で決まる', () => {
        const game = swapGame();
        // 先手が(0,3)に赤。後手がスワップして赤になり、4列目を下まで伸ばす。元の先手は青で別の列に置く
        playSquares(game, [sq([0, 3])]);
        game.applyCommand(1, { type: 'swap' });
        const moves = [];
        for (let r = 0; r < 10; r++) moves.push(sq([r, 8]), sq([r + 1, 3]));
        // 青（席0）から始まる。最後に赤（席1）が (10,3) を置いて勝つ
        playSquares(game, moves);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(1);
        expect(game.seatColor(1)).toBe(RED);
    });

    it('firstSeat が1でも、スワップの規則は同じ（後手＝席0）', () => {
        const game = swapGame({ firstSeat: 1 });
        playSquares(game, [sq([2, 2])]);
        expect(game.current).toBe(0);
        expect(game.canSwap(0)).toBe(true);
        expect(game.applyCommand(0, { type: 'swap' })).toBe(true);
        expect(game.redSeat).toBe(0);
        expect(game.current).toBe(1);
    });
});

describe('記録からの再現', () => {
    it('記録を渡すと、同じ局面になる（途中でも終局でも。スワップの有無どちらも）', () => {
        for (let seed = 1; seed <= 10; seed++) {
            const random = createRandom(seed);
            const game = newGame([false, false], { swap: seed % 2 === 0, firstSeat: seed % 3 === 0 ? 1 : 0 });
            let steps = 0;
            while (!game.isOver() && steps++ < CELLS) {
                if (game.canSwap() && random() < 0.5) game.applyCommand(game.current, { type: 'swap' });
                else {
                    const moves = game.moves();
                    game.applyCommand(game.current, { type: 'place', sq: moves[Math.floor(random() * moves.length)] });
                }
                const { players: p, options, commands } = JSON.parse(JSON.stringify(game.persist()));
                expect(snapshot(Game.replay(p, options, commands))).toBe(snapshot(game));
            }
        }
    });

    it('再現できない記録は投げる', () => {
        expect(() => Game.replay(players([false, false]), {}, [{ playerId: 1, command: { type: 'place', sq: 0 } }])).toThrow();
        expect(() => Game.replay(players([false, false]), {}, [{ playerId: 0, command: { type: 'swap' } }])).toThrow();
    });
});

describe('ビュー', () => {
    it('盤は公開。置けるマス・スワップできるか・自分の番かどうかが分かる', () => {
        const game = newGame([false, false], { swap: true });
        playSquares(game, [sq([3, 3])]);
        const view = createGameView(game, 1);
        expect(view.moves).toHaveLength(CELLS - 1);
        expect(view.moves).not.toContain(sq([3, 3]));
        expect(view.myTurn).toBe(true);
        expect(view.canSwap).toBe(true);
        expect(view.swapEnabled).toBe(true);
        expect(createGameView(game, 0).myTurn).toBe(false);
        expect(createGameView(game, null).myTurn).toBe(false);
        view.board[0] = 1;
        expect(game.board[0]).toBe(0);
    });
});
