import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { cellOf } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { newGame, openedGame, gameWith, boardOf, sq, snapshot, place, players } from './helpers.js';

const cmd = (game, ...sqs) => game.applyCommand(game.current, { type: 'place', sqs });

describe('最初の1個と、2個ずつ', () => {
    it('黒が石を1個だけ置く。そのあと白・黒…と2個ずつ交互に置く', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.need()).toBe(1);
        expect(cmd(game, sq([7, 7]))).toBe(true);
        expect(game.current).toBe(1);
        expect(game.need()).toBe(2);
        expect(cmd(game, sq([6, 6]), sq([8, 7]))).toBe(true);
        expect(game.current).toBe(0);
        expect(game.need()).toBe(2);
        expect(cmd(game, sq([7, 6]), sq([6, 8]))).toBe(true);
        expect(game.pieces()).toEqual([3, 2]);
        expect(game.ply).toBe(3);
        expect(game.board[sq([6, 6])]).toBe(2);
        expect(game.board[sq([7, 6])]).toBe(1);
        expect(game.commands).toHaveLength(3);
        expect(game.commands[1]).toEqual({ playerId: 1, command: { type: 'place', sqs: [sq([6, 6]), sq([8, 7])] } });
        expect(game.lastMove).toEqual({ seat: 0, side: 1, sqs: [sq([7, 6]), sq([6, 8])] });
        expect(game.logs).toHaveLength(3);
        expect(game.events.map(e => e.type)).toEqual(['place', 'place', 'place']);
    });

    it('firstSeat を1にすると、席1が黒で先に置く', () => {
        const game = newGame([false, false], { firstSeat: 1 });
        expect(game.current).toBe(1);
        expect(game.seatSide(1)).toBe(1);
        expect(game.seatSide(0)).toBe(2);
        expect(cmd(game, sq([7, 7]))).toBe(true);
        expect(game.board[sq([7, 7])]).toBe(1);
        expect(game.current).toBe(0);
    });

    it('個数の違い・同じマス・置いてあるマス・盤の外・相手の番・知らない操作は断り、状態を変えない', () => {
        const game = openedGame();
        const before = snapshot(game);
        const bad = [
            { type: 'place', sqs: [sq([1, 1])] },
            { type: 'place', sqs: [sq([1, 1]), sq([1, 2]), sq([1, 3])] },
            { type: 'place', sqs: [sq([1, 1]), sq([1, 1])] },
            { type: 'place', sqs: [sq([7, 7]), sq([1, 1])] },
            { type: 'place', sqs: [-1, 3] },
            { type: 'place', sqs: [3, 225] },
            { type: 'place', sqs: [3, 1.5] },
            { type: 'place', sqs: ['3', '4'] },
            { type: 'place', sqs: 5 },
            { type: 'place' },
            { type: 'remove', sq: 3 },
            { type: 'move', from: 0, to: 2 },
            'place',
            null
        ];
        bad.forEach(command => {
            expect(game.applyCommand(1, command), JSON.stringify(command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        // 黒（席0）の番ではないので、席0 の操作は断られる
        expect(game.applyCommand(0, { type: 'place', sqs: [sq([1, 1]), sq([1, 2])] })).toBe(false);
        expect(snapshot(game)).toBe(before);
        // 最初の1個は、2個では断られる
        const fresh = newGame([false, false]);
        expect(fresh.applyCommand(0, { type: 'place', sqs: [1, 2] })).toBe(false);
        expect(fresh.commands).toHaveLength(0);
    });
});

describe('勝ち・引き分け', () => {
    it('2個で6個並べたら勝ち。並びと理由が残り、以後の操作は断る', () => {
        // 黒：横に4個（行7の列 4〜7）。白は遠く
        const game = gameWith(boardOf([[7, 4], [7, 5], [7, 6], [7, 7]], [[2, 2], [12, 12], [3, 9]]), { current: 0 });
        expect(cmd(game, sq([7, 8]), sq([7, 9]))).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.winReason).toBe('six');
        expect(game.winLine).toEqual([4, 5, 6, 7, 8, 9].map(c => sq([7, c])));
        expect(game.actors()).toEqual([]);
        expect(game.logs.at(-1)).toContain('勝ち');
        expect(game.events.at(-1)).toMatchObject({ type: 'end', winner: 0, reason: 'six' });
        const before = snapshot(game);
        expect(cmd(game, sq([1, 1]), sq([1, 2]))).toBe(false);
        expect(game.applyCommand(1, { type: 'place', sqs: [sq([1, 1]), sq([1, 2])] })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('白でも、縦・斜めでも勝てる。7個並んでもよい', () => {
        const v = gameWith(boardOf([[0, 0]], [[3, 4], [4, 4], [5, 4], [6, 4]]), { current: 1 });
        expect(cmd(v, sq([7, 4]), sq([8, 4]))).toBe(true);
        expect(v.winner).toBe(1);
        const d = gameWith(boardOf([[2, 2], [3, 3], [4, 4], [6, 6], [7, 7]], [[0, 0]]), { current: 0 });
        expect(cmd(d, sq([5, 5]), sq([0, 14]))).toBe(true);
        expect(d.winner).toBe(0);
        expect(d.winLine).toHaveLength(6);
        const seven = gameWith(boardOf([[7, 1], [7, 2], [7, 3], [7, 5], [7, 6], [7, 7]], [[0, 0]]), { current: 0 });
        expect(cmd(seven, sq([7, 4]), sq([13, 13]))).toBe(true);
        expect(seven.winLine).toHaveLength(7);
    });

    it('5個では終わらない。相手の石で切れた並びも勝ちでない', () => {
        const five = gameWith(boardOf([[7, 4], [7, 5], [7, 6], [7, 7]], [[7, 9], [1, 1]]), { current: 0 });
        expect(cmd(five, sq([7, 8]), sq([12, 12]))).toBe(true);
        expect(five.isOver()).toBe(false);
        expect(five.current).toBe(1);
    });

    it('盤が埋まったら引き分け', () => {
        // 同じ色が3個以上は並ばない模様で盤を埋め、最後の1マスだけ空ける
        const n = 15;
        const color = (r, c) => 1 + ((r >> 1) + c) % 2;
        const board = Array.from({ length: n * n }, (_, i) => color((i / n) | 0, i % n));
        const last = cellOf(14, 14, n);
        const side = board[last];
        board[last] = 0;
        // 黒（席0）が置くなら黒の色、白（席1）が置くなら白の色の席にする
        const game = gameWith(board, { current: side === 1 ? 0 : 1, turnNo: 100 });
        expect(game.need()).toBe(1);
        expect(game.applyCommand(game.current, { type: 'place', sqs: [last] })).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBeNull();
        expect(game.winReason).toBe('full');
        expect(game.winLine).toBeNull();
        expect(createGameView(game, 0).winner).toBeNull();
    });
});

describe('ランダムな試合と記録からの再現', () => {
    const randomGame = (seed, size = 15) => {
        const random = createRandom(seed);
        const game = newGame([false, false], { size });
        for (let step = 0; step < size * size && !game.isOver(); step++) {
            const sqs = [];
            while (sqs.length < game.need()) {
                const s = Math.floor(random() * size * size);
                if (game.board[s] === 0 && !sqs.includes(s)) sqs.push(s);
            }
            expect(cmd(game, ...sqs), game.lastError).toBe(true);
        }
        return game;
    };

    it('ランダムに置いても矛盾なく最後まで進む（15×15・19×19）', () => {
        for (const [seed, size] of [[1, 15], [2, 15], [3, 19], [4, 19]]) {
            const game = randomGame(seed, size);
            expect(game.isOver(), `${seed} ${size}`).toBe(true);
            const stones = game.pieces();
            expect(stones[0] + stones[1]).toBe(size * size - game.empties);
            expect(game.empties).toBe(game.board.filter(v => v === 0).length);
        }
    });

    it('通らない記録は再現で例外になる', () => {
        const game = openedGame();
        const saved = game.persist();
        saved.commands.push({ playerId: 1, command: { type: 'place', sqs: [sq([7, 7]), sq([1, 1])] } });
        expect(() => Game.replay(saved.players, saved.options, saved.commands)).toThrow();
    });
});

describe('記録からの再現', () => {
    it('同じ記録から、盤・手番・ログ・出来事・勝ちの並びがそっくり同じになる', () => {
        const game = randomPlay(5);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const replayed = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(replayed)).toBe(snapshot(game));
        expect(replayed.winLine).toEqual(game.winLine);
    });

    it('途中までの記録でも、その手数の局面になる', () => {
        const game = randomPlay(6);
        const saved = game.persist();
        const part = Game.replay(saved.players, saved.options, saved.commands.slice(0, 3));
        expect(part.ply).toBe(3);
        expect(part.isOver()).toBe(false);
        expect(part.current).toBe(1 - part.lastMove.seat);
        expect(part.pieces()[0] + part.pieces()[1]).toBe(5);
    });

    function randomPlay(seed) {
        const random = createRandom(seed);
        const game = new Game(players([false, false]), { size: 15 });
        while (!game.isOver()) {
            const sqs = [];
            while (sqs.length < game.need()) {
                const s = Math.floor(random() * 225);
                if (game.board[s] === 0 && !sqs.includes(s)) sqs.push(s);
            }
            cmd(game, ...sqs);
        }
        return game;
    }
});

describe('ビュー', () => {
    it('置く石の数（need）・自分の番・勝ちの並びが入る。余計な内部の状態は入らない', () => {
        const game = newGame([false, false]);
        const v0 = createGameView(game, 0);
        expect(v0).toMatchObject({ you: 0, size: 15, need: 1, myTurn: true, over: false, winner: null, winLine: null });
        expect(createGameView(game, 1).myTurn).toBe(false);
        expect(createGameView(game, null).myTurn).toBe(false);
        place(game, sq([7, 7]));
        const v1 = createGameView(game, 1);
        expect(v1.need).toBe(2);
        expect(v1.myTurn).toBe(true);
        expect(v1.pieces).toEqual([1, 0]);
        expect(v1.lastMove.sqs).toEqual([sq([7, 7])]);
        v1.board[0] = 9;
        expect(game.board[0]).toBe(0);
        expect(JSON.stringify(v1)).not.toContain('commands');
    });

    it('終わると need は 0、勝ちの並びが入る', () => {
        const game = gameWith(boardOf([[7, 4], [7, 5], [7, 6], [7, 7]], [[1, 1]]), { current: 0 });
        cmd(game, sq([7, 8]), sq([7, 9]));
        const view = createGameView(game, 1);
        expect(view.over).toBe(true);
        expect(view.need).toBe(0);
        expect(view.winner).toBe(0);
        expect(view.winLine).toHaveLength(6);
        expect(view.myTurn).toBe(false);
    });
});
