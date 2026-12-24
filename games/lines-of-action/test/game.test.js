import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { FIRST, SECOND, MAX_PLY, positionHash } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { newGame, players, gameWith, boardOf, sq, move, snapshot } from './helpers.js';

describe('進行', () => {
    it('先手（黒）が先に動かし、交互に動かす。動かした駒は元のマスから消える', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.seatSide(0)).toBe(FIRST);
        expect(game.seatSide(1)).toBe(SECOND);
        move(game, sq([0, 3]), sq([2, 3]));
        expect(game.current).toBe(1);
        expect(game.board[sq([0, 3])]).toBe(0);
        expect(game.board[sq([2, 3])]).toBe(FIRST);
        move(game, sq([3, 0]), sq([3, 2]));
        expect(game.current).toBe(0);
        expect(game.ply).toBe(2);
        expect(game.lastMove).toMatchObject({ seat: 1, from: sq([3, 0]), to: sq([3, 2]), captured: [] });
    });

    it('firstSeat を1にすると、席1が先手（黒）で先に動かす', () => {
        const game = newGame([false, false], { firstSeat: 1 });
        expect(game.firstSeat).toBe(1);
        expect(game.current).toBe(1);
        expect(game.seatSide(1)).toBe(FIRST);
        expect(game.applyCommand(0, { type: 'move', from: sq([3, 0]), to: sq([3, 2]) })).toBe(false);
        expect(game.applyCommand(1, { type: 'move', from: sq([0, 3]), to: sq([2, 3]) })).toBe(true);
    });

    it('断る操作は状態を変えない', () => {
        const game = newGame([false, false]);
        const before = snapshot(game);
        const bad = [
            { type: 'pass' }, null, 'move', { type: 'move', from: 999, to: 1 }, { type: 'move', from: '3', to: '5' },
            { type: 'move', from: sq([0, 3]), to: sq([1, 3]) },      // 距離が合わない
            { type: 'move', from: sq([0, 3]), to: sq([0, 4]) },      // 自分の駒の上
            { type: 'move', from: sq([0, 3]), to: sq([0, 3]) },
            { type: 'move', from: sq([3, 0]), to: sq([3, 2]) },      // 相手の駒
            { type: 'move', from: sq([4, 4]), to: sq([5, 4]) }       // 駒がない
        ];
        bad.forEach(command => expect(game.applyCommand(0, command), JSON.stringify(command)).toBe(false));
        expect(game.applyCommand(1, { type: 'move', from: sq([3, 0]), to: sq([3, 2]) })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('相手の駒のあるマスに止まると取る。取られた駒は盤から消え、取った数・記録・ログに残る', () => {
        const game = gameWith(boardOf([[4, 0], [4, 2], [7, 7]], [[4, 3], [0, 0], [0, 5]]), { current: 0 });
        move(game, sq([4, 0]), sq([4, 3]));
        expect(game.board[sq([4, 3])]).toBe(FIRST);
        expect(game.lastMove.captured).toEqual([sq([4, 3])]);
        expect(game.captured).toEqual([1, 0]);
        expect(game.logs.at(-1)).toContain('取る');
        expect(game.pieces()).toEqual([3, 2]);
        expect(game.isOver()).toBe(false);
    });

    it('動かした側が連結すれば勝ち', () => {
        // 黒の (3,2)(3,3)(4,4)(5,4) に、(5,6) の駒が (4,5) へ入ってつながる
        const game = gameWith(boardOf([[3, 2], [3, 3], [4, 4], [5, 4], [5, 6]], [[1, 1], [6, 6], [2, 6]]), { current: 0 });
        move(game, sq([5, 6]), sq([4, 5]));
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.winReason).toBe('connect');
        expect(game.applyCommand(1, { type: 'move', from: sq([1, 1]), to: sq([2, 2]) })).toBe(false);
        expect(game.logs.at(-1)).toContain('勝ち');
    });

    it('1手で両方が連結したら、動かした側の勝ち', () => {
        // 白はすでに連結している（作った局面）。黒が連結を完成させた手で、両方が連結 → 動かした黒の勝ち
        const board = boardOf([[3, 2], [3, 3], [4, 4], [5, 4], [5, 6]], [[1, 0], [2, 0]]);
        const game = gameWith(board, { current: 0 });
        move(game, sq([5, 6]), sq([4, 5]));
        expect(game.winner).toBe(0);
        expect(game.winReason).toBe('connect');
        // 白が動かして両方つながる形でも、動かした白の勝ち
        const flipped = gameWith(boardOf([[1, 0], [2, 0]], [[3, 2], [3, 3], [4, 4], [5, 4], [5, 6]]), { current: 1 });
        move(flipped, sq([5, 6]), sq([4, 5]));
        expect(flipped.winner).toBe(1);
    });

    it('相手の駒を取った結果、相手だけが連結したら、相手（取られた側）の勝ち', () => {
        // 白 (4,4)(4,5) と離れた (0,0)。黒の (2,0) が縦の線の2個ぶん上へ進んで (0,0) を取ると、白は連結し、黒は連結しない
        const game = gameWith(boardOf([[2, 0], [7, 7]], [[4, 4], [4, 5], [0, 0]]), { current: 0 });
        move(game, sq([2, 0]), sq([0, 0]));
        expect(game.captured).toEqual([1, 0]);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(1);
        expect(game.winReason).toBe('connect');
    });

    it('連結していなければ続く', () => {
        const game = newGame([false, false]);
        move(game, sq([0, 3]), sq([2, 3]));
        expect(game.isOver()).toBe(false);
    });

    it('同じ局面が3回出たら引き分け', () => {
        const game = gameWith(boardOf([[0, 0], [7, 7]], [[0, 7], [7, 0]]), { current: 0 });
        game.hashes = [positionHash(game.board, FIRST)];
        game.repeats = new Map([[game.hashes[0], 1]]);
        const loop = [[sq([0, 0]), sq([2, 2])], [sq([0, 7]), sq([2, 5])], [sq([2, 2]), sq([0, 0])], [sq([2, 5]), sq([0, 7])]];
        for (let round = 0; round < 3 && !game.isOver(); round++) loop.forEach(([f, t]) => { if (!game.isOver()) move(game, f, t); });
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBeNull();
        expect(game.winReason).toBe('repeat');
        expect(game.logs.at(-1)).toContain('引き分け');
    });

    it(`${MAX_PLY}手に達したら引き分け`, () => {
        const game = gameWith(boardOf([[0, 0], [7, 7]], [[0, 7], [7, 0]]), { current: 0 });
        game.ply = MAX_PLY - 1;
        move(game, sq([0, 0]), sq([2, 2]));
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBeNull();
        expect(game.winReason).toBe('limit');
    });
});

describe('ランダムな試合と記録からの再現', () => {
    const randomGame = (seed, firstSeat = 0) => {
        const game = new Game(players([false, false]), { firstSeat });
        const random = createRandom(seed);
        for (let i = 0; i < 400 && !game.isOver(); i++) {
            const moves = game.moves();
            expect(moves.length).toBeGreaterThan(0);
            const m = moves[Math.floor(random() * moves.length)];
            expect(game.applyCommand(game.current, { type: 'move', from: m.from, to: m.to })).toBe(true);
        }
        return game;
    };

    it('ランダムに動かしても矛盾なく進み、記録から同じ状態を再現できる', () => {
        for (const [seed, firstSeat] of [[1, 0], [2, 1], [3, 0], [4, 1], [5, 0]]) {
            const game = randomGame(seed, firstSeat);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const replayed = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(replayed), `${seed}`).toBe(snapshot(game));
        }
    });

    it('通らない記録は再現で例外になる', () => {
        expect(() => Game.replay(players([false, false]), {}, [{ playerId: 0, command: { type: 'move', from: 0, to: 1 } }])).toThrow();
    });
});

describe('記録からの再現', () => {
    it('同じ記録から、盤・手番・取った数・ログ・出来事がそっくり同じになる', () => {
        const game = newGame([false, false]);
        move(game, sq([0, 3]), sq([2, 3]));
        move(game, sq([3, 0]), sq([3, 2]));
        move(game, sq([2, 3]), sq([2, 6]));
        const again = Game.replay(game.players, game.options, game.commands);
        expect(snapshot(again)).toBe(snapshot(game));
        expect(again.logs).toEqual(game.logs);
    });

    it('途中までの記録でも、その手数の局面になる', () => {
        const game = newGame([false, false]);
        for (let i = 0; i < 6; i++) { const m = game.moves()[i * 3]; move(game, m.from, m.to); }
        for (const cut of [0, 1, 3, game.commands.length]) {
            expect(Game.replay(game.players, game.options, game.commands.slice(0, cut)).ply).toBe(cut);
        }
    });
});

describe('ビュー', () => {
    it('手番の席にだけ myTurn が付き、動かせる手には取れるかが入る。終わると手は空', () => {
        const game = newGame([false, false]);
        const v0 = createGameView(game, 0);
        const v1 = createGameView(game, 1);
        expect(v0.myTurn).toBe(true);
        expect(v1.myTurn).toBe(false);
        expect(v0.moves).toHaveLength(36);
        expect(v0.moves[0]).toHaveProperty('capture');
        expect(v0.firstSeat).toBe(0);
        expect(v0.pieces).toEqual([12, 12]);
        expect(v0.largest).toEqual([6, 6]);
        expect(v0.captured).toEqual([0, 0]);
        expect(createGameView(game, null).myTurn).toBe(false);
        const done = gameWith(boardOf([[3, 2], [3, 3], [4, 4], [5, 4], [5, 6]], [[1, 1], [6, 6], [2, 6]]), { current: 0 });
        move(done, sq([5, 6]), sq([4, 5]));
        const view = createGameView(done, 0);
        expect(view.over).toBe(true);
        expect(view.moves).toEqual([]);
        expect(view.winner).toBe(0);
        expect(view.largest[0]).toBe(5);
    });

    it('同じ局面の繰り返しを避けるための局面の印を、最後に取る手があった所から入れる', () => {
        const game = newGame([false, false]);
        expect(createGameView(game, 0).recent).toHaveLength(1);
        move(game, sq([0, 3]), sq([2, 3]));
        move(game, sq([3, 0]), sq([3, 2]));
        expect(createGameView(game, 0).recent).toHaveLength(3);
        expect(game.recentHashes().at(-1)).toBe(positionHash(game.board, FIRST));
    });
});

describe('同じ局面の回数（案内の予告に使う）', () => {
    it('ビューに、今の局面が何回目かが入る', async () => {
        const { createGameView: viewOf } = await import('../public/js/game-view.js');
        const { default: Game } = await import('../public/js/game.js');
        const game = new Game([{ name: 'A' }, { name: 'B' }]);
        expect(viewOf(game, 0).repeat).toBe(1);
        game.repeats.set(game.hashes.at(-1), 2);
        expect(viewOf(game, 0).repeat).toBe(2);
    });
});
