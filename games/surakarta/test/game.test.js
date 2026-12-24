import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { FIRST, SECOND, MAX_PLY, positionHash, legalMoves } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { newGame, players, gameWith, boardOf, sq, move, snapshot } from './helpers.js';

describe('進行', () => {
    it('先手（黒）が先に動かし、交互に動かす。動かした駒は元のマスから消える', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.seatSide(0)).toBe(FIRST);
        expect(game.seatSide(1)).toBe(SECOND);
        move(game, sq([4, 0]), sq([3, 0]));
        expect(game.current).toBe(1);
        expect(game.board[sq([4, 0])]).toBe(0);
        expect(game.board[sq([3, 0])]).toBe(FIRST);
        move(game, sq([1, 0]), sq([2, 0]));
        expect(game.current).toBe(0);
        expect(game.ply).toBe(2);
        expect(game.lastMove).toMatchObject({ seat: 1, from: sq([1, 0]), to: sq([2, 0]), captured: [] });
    });

    it('firstSeat を1にすると、席1が先手（黒）で先に動かす', () => {
        const game = newGame([false, false], { firstSeat: 1 });
        expect(game.firstSeat).toBe(1);
        expect(game.current).toBe(1);
        expect(game.seatSide(1)).toBe(FIRST);
        expect(game.applyCommand(0, { type: 'move', from: sq([1, 0]), to: sq([2, 0]) })).toBe(false);
        expect(game.applyCommand(1, { type: 'move', from: sq([4, 0]), to: sq([3, 0]) })).toBe(true);
    });

    it('断る操作は状態を変えない', () => {
        const game = newGame([false, false]);
        const before = snapshot(game);
        const bad = [
            { type: 'pass' }, null, 'move', { type: 'move', from: 999, to: 1 }, { type: 'move', from: '3', to: '5' },
            { type: 'move', from: sq([4, 0]), to: sq([2, 0]) },      // 2マスは動けない
            { type: 'move', from: sq([4, 0]), to: sq([5, 0]) },      // 自分の駒の上
            { type: 'move', from: sq([4, 0]), to: sq([4, 0]) },
            { type: 'move', from: sq([1, 0]), to: sq([2, 0]) },      // 相手の駒
            { type: 'move', from: sq([2, 2]), to: sq([3, 2]) },      // 駒がない
            { type: 'move', from: sq([4, 0]), to: sq([1, 0]) }       // 角の駒の列（ループに載らない）は取れない
        ];
        bad.forEach(command => expect(game.applyCommand(0, command), JSON.stringify(command)).toBe(false));
        expect(game.applyCommand(1, { type: 'move', from: sq([1, 0]), to: sq([2, 0]) })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('取る動きで相手の駒のあるマスに止まると取る。取られた駒は盤から消え、取った数・記録・ログに残る', () => {
        const game = gameWith(boardOf([[4, 1], [5, 5]], [[1, 1], [0, 0], [0, 5]]), { current: 0 });
        move(game, sq([4, 1]), sq([1, 1]));
        expect(game.board[sq([1, 1])]).toBe(FIRST);
        expect(game.board[sq([4, 1])]).toBe(0);
        expect(game.lastMove.captured).toEqual([sq([1, 1])]);
        expect(game.captured).toEqual([1, 0]);
        expect(game.logs.at(-1)).toContain('取る');
        expect(game.pieces()).toEqual([2, 2]);
        expect(game.isOver()).toBe(false);
    });

    it('相手の駒をすべて取れば勝ち。終わったあとは動かせない', () => {
        const game = gameWith(boardOf([[4, 1], [5, 5]], [[1, 1]]), { current: 0 });
        move(game, sq([4, 1]), sq([1, 1]));
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.winReason).toBe('allcaptured');
        expect(game.applyCommand(1, { type: 'move', from: sq([0, 0]), to: sq([1, 0]) })).toBe(false);
        expect(game.logs.at(-1)).toContain('勝ち');
    });

    it('後手が最後の駒を取っても勝ち', () => {
        const game = gameWith(boardOf([[4, 1]], [[1, 1], [0, 5]]), { current: 1 });
        move(game, sq([1, 1]), sq([4, 1]));
        expect(game.winner).toBe(1);
        expect(game.winReason).toBe('allcaptured');
    });

    it('動かせる駒がない側は負け', () => {
        // 後手の駒は四隅に囲まれた（0,0）だけ。隣は先手の駒でふさがり、ループにも載らない
        const game = gameWith(boardOf([[0, 1], [1, 0], [1, 1], [5, 5]], [[0, 0]]), { current: 0 });
        move(game, sq([5, 5]), sq([4, 5]));
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.winReason).toBe('stuck');
    });

    it('取る動きがない普通の手の後は続く', () => {
        const game = newGame([false, false]);
        move(game, sq([4, 0]), sq([3, 0]));
        expect(game.isOver()).toBe(false);
    });

    it('同じ局面が3回出たら引き分け', () => {
        const game = gameWith(boardOf([[0, 0], [5, 5]], [[0, 5], [5, 0]]), { current: 0 });
        game.hashes = [positionHash(game.board, FIRST)];
        game.repeats = new Map([[game.hashes[0], 1]]);
        const loop = [[sq([0, 0]), sq([1, 1])], [sq([0, 5]), sq([1, 4])], [sq([1, 1]), sq([0, 0])], [sq([1, 4]), sq([0, 5])]];
        for (let round = 0; round < 3 && !game.isOver(); round++) loop.forEach(([f, t]) => { if (!game.isOver()) move(game, f, t); });
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBeNull();
        expect(game.winReason).toBe('repeat');
        expect(game.logs.at(-1)).toContain('引き分け');
    });

    it(`${MAX_PLY}手に達したら引き分け`, () => {
        const game = gameWith(boardOf([[0, 0], [5, 5]], [[0, 5], [5, 0]]), { current: 0 });
        game.ply = MAX_PLY - 1;
        move(game, sq([0, 0]), sq([1, 1]));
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
        move(game, sq([4, 0]), sq([3, 0]));
        move(game, sq([1, 0]), sq([2, 0]));
        move(game, sq([3, 0]), sq([2, 1]));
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
    it('直前の手が取りなら通った道が入り、次の取らない手で消える。記録から再現しても同じ', () => {
        const game = gameWith(boardOf([[1, 2], [5, 5]], [[3, 4], [0, 0]]), { current: 0 });
        move(game, sq([1, 2]), sq([3, 4]));
        expect(createGameView(game, 1).lastMove.route).toEqual([[1, 3], [1, 4], [1, 5], [0, 4], [1, 4], [2, 4]].map(sq));
        move(game, sq([0, 0]), sq([1, 0]));
        expect(createGameView(game, 0).lastMove.route).toBeNull();
    });

    it('手番の席にだけ myTurn が付き、動かせる手には取れるかが入る。終わると手は空', () => {
        const game = newGame([false, false]);
        const v0 = createGameView(game, 0);
        const v1 = createGameView(game, 1);
        expect(v0.myTurn).toBe(true);
        expect(v1.myTurn).toBe(false);
        expect(v0.moves).toHaveLength(legalMoves(game.board, FIRST).length);
        expect(v0.moves.filter(m => m.capture)).toHaveLength(0);
        expect(v0.repeat).toBe(1);
        expect(v0.firstSeat).toBe(0);
        expect(v0.pieces).toEqual([12, 12]);
        expect(v0.captured).toEqual([0, 0]);
        expect(createGameView(game, null).myTurn).toBe(false);
        const done = gameWith(boardOf([[4, 1], [5, 5]], [[1, 1]]), { current: 0 });
        move(done, sq([4, 1]), sq([1, 1]));
        const view = createGameView(done, 0);
        expect(view.over).toBe(true);
        expect(view.moves).toEqual([]);
        expect(view.winner).toBe(0);
        expect(view.pieces).toEqual([2, 0]);
    });

    it('同じ局面の繰り返しを避けるための局面の印を、最後に取る手があった所から入れる', () => {
        const game = newGame([false, false]);
        expect(createGameView(game, 0).recent).toHaveLength(1);
        move(game, sq([4, 0]), sq([3, 0]));
        move(game, sq([1, 0]), sq([2, 0]));
        expect(createGameView(game, 0).recent).toHaveLength(3);
        expect(game.recentHashes().at(-1)).toBe(positionHash(game.board, FIRST));
    });
});
