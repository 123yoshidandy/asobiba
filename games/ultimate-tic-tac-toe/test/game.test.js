import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { X, O, CELLS, DRAW_BOARD, computeOwners, bigWinner, legalMoves } from '../public/js/rules.js';
import { newGame, cellsOf, setBoard, snapshot, players, playSquares, playRandom } from './helpers.js';

const place = (game, seat, sq) => game.applyCommand(seat, { type: 'place', sq });

describe('進行', () => {
    it('朱が先手で、交互に打つ。最初の手は、どの小盤のどのマスでもよい', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.seatMark(0)).toBe(X);
        expect(game.forced).toBe(-1);
        expect(game.moves().length).toBe(CELLS);
        expect(place(game, 0, 40)).toBe(true);      // 真ん中の小盤の真ん中
        expect(game.current).toBe(1);
        expect(game.cells[40]).toBe(X);
        expect(game.lastMove).toMatchObject({ seat: 0, sq: 40, mark: X });
        expect(game.ply).toBe(1);
    });

    it('firstSeat を1にすると、席1が朱で先に打つ', () => {
        const game = new Game(players([false, false]), { firstSeat: 1 });
        expect(game.current).toBe(1);
        expect(game.seatMark(1)).toBe(X);
        place(game, 1, 0);
        expect(game.cells[0]).toBe(X);
    });

    it('打ったマスの位置が、次に打つ小盤になる（その小盤の空きマスだけが打てる）', () => {
        const game = newGame([false, false]);
        place(game, 0, 9 * 4 + 2);                  // 真ん中の小盤の右上 → 次は右上の小盤
        expect(game.forced).toBe(2);
        expect(game.moves()).toEqual([18, 19, 20, 21, 22, 23, 24, 25, 26]);
        expect(place(game, 1, 9 * 3 + 5)).toBe(false);
        expect(game.lastError).toBe('その小盤には打てません。送り先の小盤に打ちます');
        expect(place(game, 1, 9 * 2 + 6)).toBe(true);   // 右上の小盤の左下 → 次は左下の小盤
        expect(game.forced).toBe(6);
    });

    it('断る操作は状態を変えない', () => {
        const game = newGame([false, false]);
        playSquares(game, [9 * 4 + 4]);
        const before = snapshot(game);
        const bad = [[0, { type: 'place', sq: 40 }], [1, { type: 'place', sq: 40 }], [1, { type: 'place', sq: CELLS }], [1, { type: 'place', sq: -1 }],
            [1, { type: 'place', sq: 1.5 }], [1, { type: 'place', sq: '3' }], [1, { type: 'drop', col: 2 }], [1, { type: 'swap' }], [1, null], [1, 'place'],
            [1, { type: 'place', sq: 0 }]];
        bad.forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('印のあるマスには打てない', () => {
        const game = newGame([false, false]);
        setBoard(game, cellsOf({ 0: 'X........' }), { current: 1, forced: 0 });
        expect(place(game, 1, 0)).toBe(false);
        expect(game.lastError).toBe('そのマスには印があります');
    });
});

describe('小盤を取る・引き分けの小盤', () => {
    it('小盤の中で三目を作ると、その小盤を取る。取ったあとの送り先は、打った位置の小盤', () => {
        const game = newGame([false, false]);
        setBoard(game, cellsOf({ 4: 'XX.O.O...' }), { current: 0, forced: 4 });
        expect(place(game, 0, 4 * 9 + 2)).toBe(true);   // 上の段が揃う。位置2 → 右上の小盤へ
        expect(game.owners[4]).toBe(X);
        expect(game.forced).toBe(2);
        expect(game.events.at(-1)).toMatchObject({ type: 'place', seat: 0, sq: 38, mark: X, taken: 4 });
        expect(game.logs.at(-1)).toContain('中央の小盤を取った');
        // 取った小盤には、もう打てない
        const next = newGame([false, false]);
        setBoard(next, game.cells, { current: 1, forced: -1 });
        expect(place(next, 1, 4 * 9 + 8)).toBe(false);
        expect(next.lastError).toBe('その小盤はもう決まっています');
    });

    it('三目なしで埋まった小盤は、引き分けの小盤（誰の取り分でもない）', () => {
        const game = newGame([false, false]);
        // 左上の小盤は XOXXOOOX. の形。朱が最後の1マス（位置8）に打つと、三目なしで埋まる
        setBoard(game, cellsOf({ 0: 'XOXXOOOX.' }), { current: 0, forced: 0 });
        place(game, 0, 8);
        expect(game.owners[0]).toBe(DRAW_BOARD);
        expect(game.events.at(-1).full).toBe(0);
        expect(game.isOver()).toBe(false);
        expect(game.counts().boards).toEqual({ x: 0, o: 0, draw: 1, open: 8 });
    });

    it('送り先の小盤が取られているか埋まっているときは、決まっていない小盤のどこにでも打てる', () => {
        const game = newGame([false, false]);
        // 真ん中の小盤は朱が取っている。藍が、どこかの小盤の中央に打つと、送り先は真ん中の小盤 → どこでもよい
        setBoard(game, cellsOf({ 4: 'XXX......', 0: 'X........' }), { current: 1, forced: 0 });
        place(game, 1, 4);
        expect(game.forced).toBe(-1);
        const moves = game.moves();
        expect(moves.length).toBe(70);   // 真ん中の小盤以外の空きマス全部（左上の小盤は2マス埋まっている）
        expect(moves.some(sq => Math.floor(sq / 9) === 4)).toBe(false);
    });
});

describe('勝ちと引き分け', () => {
    it('取った小盤を3つ並べたら勝ち。並んだ小盤が winLine になる', () => {
        const game = newGame([false, false]);
        setBoard(game, cellsOf({ 0: 'XXX......', 4: 'XXX......', 8: 'XX.OO....' }), { current: 0, forced: 8 });
        place(game, 0, 8 * 9 + 2);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.draw).toBe(false);
        expect(game.winLine).toEqual([0, 4, 8]);
        expect(game.logs.at(-1)).toContain('P0の勝ち');
        expect(game.moves()).toEqual([]);
        expect(game.actors()).toEqual([]);
        expect(place(game, 1, 1)).toBe(false);
        expect(game.lastError).toBe('ゲームは終わっています');
    });

    it('最後の小盤が決まって、三目が出ていなければ引き分け', () => {
        const game = newGame([false, false]);
        // 朱 藍 朱 / 藍 朱 藍 / 藍 朱 [最後]。最後の小盤は、三目なしで埋まる
        const cells = cellsOf({
            0: 'XXX......', 1: 'OOO......', 2: 'XXX......',
            3: 'OOO......', 4: 'XXX......', 5: 'OOO......',
            6: 'OOO......', 7: 'XXX......', 8: 'XOXXOOOX.'
        });
        setBoard(game, cells, { current: 0, forced: 8 });
        place(game, 0, 8 * 9 + 8);
        expect(game.owners[8]).toBe(DRAW_BOARD);
        expect(bigWinner(game.owners)).toBe(null);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(null);
        expect(game.draw).toBe(true);
        expect(game.logs.at(-1)).toContain('引き分け');
    });
});

describe('ランダムな試合', () => {
    it('どんな順で打っても、打てる手だけで最後まで進み、持ち主と勝ちが一致する', () => {
        for (let seed = 1; seed <= 40; seed++) {
            const game = playRandom(newGame([false, false]), createRandom(seed));
            expect(game.isOver(), `seed ${seed}`).toBe(true);
            expect(game.owners).toEqual(computeOwners(game.cells));
            const win = bigWinner(game.owners);
            if (win) {
                expect(game.winner).toBe(win.mark === X ? 0 : 1);
                expect(game.winLine).toEqual(win.line);
            } else {
                expect(game.draw).toBe(true);
                expect(game.owners.every(o => o !== 0)).toBe(true);
            }
        }
    });

    it('打てる手の数が、規則どおりの手の数と一致する（送り先あり・なしの両方を通る）', () => {
        let sawFree = false;
        let sawForced = false;
        for (let seed = 1; seed <= 8; seed++) {
            const random = createRandom(seed);
            const game = newGame([false, false]);
            while (!game.isOver()) {
                expect(game.moves()).toEqual(legalMoves(game.cells, game.owners, game.forced));
                if (game.forced >= 0) sawForced = true;
                else if (game.ply > 0) sawFree = true;
                const moves = game.moves();
                game.applyCommand(game.current, { type: 'place', sq: moves[Math.floor(random() * moves.length)] });
            }
        }
        expect(sawForced).toBe(true);
        expect(sawFree).toBe(true);
    });
});

describe('記録からの再現', () => {
    it('記録（persist）から Game.replay で、同じ状態を再現できる', () => {
        for (let seed = 1; seed <= 10; seed++) {
            const game = playRandom(newGame([false, false], { firstSeat: seed % 2 }), createRandom(seed), 30 + seed * 5);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const copy = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(copy), `seed ${seed}`).toBe(snapshot(game));
        }
    });

    it('記録にない操作は再現で失敗する', () => {
        const game = newGame([false, false]);
        expect(() => Game.replay(game.players, {}, [{ playerId: 1, command: { type: 'place', sq: 0 } }])).toThrow();
    });
});

describe('ビュー', () => {
    it('盤と持ち主は公開。送り先・打てるマス・自分の番かどうかが分かる。書き換えてもゲームは変わらない', () => {
        const game = newGame([false, false]);
        place(game, 0, 9 * 4 + 2);
        const view = createGameView(game, 1);
        expect(view.cells).toEqual(game.cells);
        expect(view.owners).toEqual(game.owners);
        expect(view.forced).toBe(2);
        expect(view.moves).toEqual(game.moves());
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 0).myTurn).toBe(false);
        expect(createGameView(game, null).myTurn).toBe(false);
        expect(view.counts).toMatchObject({ x: 1, o: 0, boards: { open: 9 } });
        view.cells[0] = O;
        view.owners[0] = O;
        expect(game.cells[0]).toBe(0);
        expect(game.owners[0]).toBe(0);
    });

    it('終わると、勝者と引き分けのしるし・打てるマスなしになる', () => {
        const game = newGame([false, false]);
        setBoard(game, cellsOf({ 0: 'XXX......', 4: 'XXX......', 8: 'XX.OO....' }), { current: 0, forced: 8 });
        place(game, 0, 8 * 9 + 2);
        const view = createGameView(game, 0);
        expect(view).toMatchObject({ over: true, winner: 0, draw: false, winLine: [0, 4, 8], moves: [], forced: -1 });
    });
});
