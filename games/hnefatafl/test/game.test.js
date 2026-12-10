import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { ATK, DEF, ATTACKER, MAX_PLY, positionHash } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { newGame, players, gameWith, boardOf, sq, move, snapshot } from './helpers.js';

describe('進行', () => {
    it('攻め手が先手で、交互に動かす。動かした駒は元のマスから消える', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.seatSide(0)).toBe(ATK);
        expect(game.seatSide(1)).toBe(DEF);
        move(game, sq([0, 3]), sq([2, 3]));
        expect(game.current).toBe(1);
        expect(game.board[sq([0, 3])]).toBe(0);
        expect(game.board[sq([2, 3])]).toBe(ATTACKER);
        move(game, sq([4, 4]), sq([4, 3]));
        expect(game.current).toBe(0);
        expect(game.ply).toBe(2);
        expect(game.lastMove).toMatchObject({ seat: 1, from: sq([4, 4]), to: sq([4, 3]), captured: [] });
    });

    it('firstSeat を1にすると、席1が攻め手で先に動かす', () => {
        const game = newGame([false, false], { firstSeat: 1 });
        expect(game.attackerSeat).toBe(1);
        expect(game.current).toBe(1);
        expect(game.applyCommand(0, { type: 'move', from: sq([0, 3]), to: sq([2, 3]) })).toBe(false);
        expect(game.applyCommand(1, { type: 'move', from: sq([0, 3]), to: sq([2, 3]) })).toBe(true);
    });

    it('盤の大きさは options.size（9 か 11）。知らない値は 11', () => {
        expect(newGame([false, false], { size: 9 }).board).toHaveLength(81);
        expect(newGame([false, false], { size: 11 }).board).toHaveLength(121);
        expect(newGame([false, false], { size: 8 }).size).toBe(11);
    });

    it('断る操作は状態を変えない', () => {
        const game = newGame([false, false]);
        const before = snapshot(game);
        const bad = [
            { type: 'pass' }, null, 'move', { type: 'move', from: 999, to: 1 }, { type: 'move', from: '3', to: '5' },
            { type: 'move', from: sq([0, 3]), to: sq([1, 4]) },      // 斜め
            { type: 'move', from: sq([0, 3]), to: sq([5, 3]) },      // 飛び越える・ふさがれている
            { type: 'move', from: sq([0, 3]), to: sq([0, 3]) },
            { type: 'move', from: sq([4, 4]), to: sq([4, 3]) }       // 相手の駒
        ];
        bad.forEach(command => expect(game.applyCommand(0, command), JSON.stringify(command)).toBe(false));
        expect(game.applyCommand(1, { type: 'move', from: sq([4, 4]), to: sq([4, 3]) })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('攻め手が守り手を挟んで取る。取られた駒は盤から消え、記録とログに残る', () => {
        const game = gameWith(boardOf(11, [[4, 2], [7, 4]], [[4, 3]], [9, 9]), { current: 0 });
        move(game, sq([7, 4]), sq([4, 4]));
        expect(game.board[sq([4, 3])]).toBe(0);
        expect(game.lastMove.captured).toEqual([sq([4, 3])]);
        expect(game.logs.at(-1)).toContain('取る');
        expect(game.counts().defenders).toBe(0);
    });

    it('王が角に着くと守り手の勝ち（その角を決め手のマスとして残す）', () => {
        const game = gameWith(boardOf(11, [[5, 2]], [], [0, 6]), { current: 1 });
        move(game, sq([0, 6]), sq([0, 10]));
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(1);
        expect(game.winReason).toBe('corner');
        expect(game.winSq).toBe(sq([0, 10]));
        expect(game.applyCommand(0, { type: 'move', from: sq([5, 2]), to: sq([5, 3]) })).toBe(false);
    });

    it('王の4方向を攻め手が囲むと、攻め手の勝ち', () => {
        const game = gameWith(boardOf(11, [[2, 4], [3, 3], [3, 5], [7, 4]], [[9, 9]], [3, 4]), { current: 0 });
        move(game, sq([7, 4]), sq([4, 4]));
        expect(game.winner).toBe(0);
        expect(game.winReason).toBe('capture');
        expect(game.winSq).toBe(sq([3, 4]));
    });

    it('王が自分から囲まれた場所に入っても取られない', () => {
        const game = gameWith(boardOf(11, [[2, 4], [3, 3], [3, 5], [8, 8]], [[9, 9]], [6, 4]), { current: 1 });
        move(game, sq([6, 4]), sq([3, 4]));
        expect(game.isOver()).toBe(false);
    });

    it('相手に動かせる駒がなければ、その側の負け', () => {
        // 攻め手の駒が角に閉じ込められた守り手しかいない、のではなく：守り手が全部取られて王も動けない
        const board = boardOf(11, [[0, 1], [1, 0], [5, 7]], [], null);
        // 守り手側は駒がないので、攻め手が動かすと「守り手に動かせる駒がない」
        const game = gameWith(board, { current: 0 });
        move(game, sq([5, 7]), sq([5, 8]));
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.winReason).toBe('stuck');
    });

    it('同じ局面が3回出たら引き分け', () => {
        const game = gameWith(boardOf(11, [[0, 3], [10, 7]], [[4, 5], [2, 9]], [6, 6]), { current: 0 });
        game.hashes = [positionHash(game.board, ATK)];
        game.repeats = new Map([[game.hashes[0], 1]]);
        const loop = [[sq([0, 3]), sq([0, 2])], [sq([4, 5]), sq([4, 4])], [sq([0, 2]), sq([0, 3])], [sq([4, 4]), sq([4, 5])]];
        for (let round = 0; round < 3 && !game.isOver(); round++) loop.forEach(([f, t]) => { if (!game.isOver()) move(game, f, t); });
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBeNull();
        expect(game.winReason).toBe('repeat');
        expect(game.logs.at(-1)).toContain('引き分け');
    });

    it(`${MAX_PLY}手に達したら引き分け`, () => {
        const game = gameWith(boardOf(11, [[0, 3], [10, 7]], [[4, 5], [2, 9]], [6, 6]), { current: 0 });
        game.ply = MAX_PLY - 1;
        move(game, sq([0, 3]), sq([0, 4]));
        expect(game.winner).toBeNull();
        expect(game.winReason).toBe('limit');
    });
});

describe('ランダムな試合と記録からの再現', () => {
    const randomGame = (size, seed, firstSeat = 0) => {
        const game = new Game(players([false, false]), { size, firstSeat });
        const random = createRandom(seed);
        for (let i = 0; i < 400 && !game.isOver(); i++) {
            const moves = game.moves();
            expect(moves.length).toBeGreaterThan(0);
            const m = moves[Math.floor(random() * moves.length)];
            expect(game.applyCommand(game.current, { type: 'move', from: m.from, to: m.to })).toBe(true);
        }
        return game;
    };

    it('ランダムに動かしても、11×11・9×9 とも矛盾なく進み、記録から同じ状態を再現できる', () => {
        for (const [size, seed, firstSeat] of [[11, 1, 0], [11, 2, 1], [9, 3, 0], [9, 4, 1]]) {
            const game = randomGame(size, seed, firstSeat);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const replayed = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(replayed), `${size} ${seed}`).toBe(snapshot(game));
        }
    });

    it('記録の再現は、途中でも終わりでも同じ（describe：記録からの再現）', () => {
        const game = randomGame(11, 7);
        for (const cut of [0, 1, 20, game.commands.length]) {
            const part = Game.replay(game.players, game.options, game.commands.slice(0, cut));
            expect(part.ply).toBe(cut);
        }
    });

    it('通らない記録は再現で例外になる', () => {
        expect(() => Game.replay(players([false, false]), {}, [{ playerId: 0, command: { type: 'move', from: 0, to: 1 } }])).toThrow();
    });
});

describe('記録からの再現', () => {
    it('同じ記録から、盤・手番・ログ・出来事がそっくり同じになる', () => {
        const game = newGame([false, false]);
        move(game, sq([0, 3]), sq([2, 3]));
        move(game, sq([4, 4]), sq([4, 3]));
        move(game, sq([2, 3]), sq([3, 3]));
        const again = Game.replay(game.players, game.options, game.commands);
        expect(snapshot(again)).toBe(snapshot(game));
        expect(again.logs).toEqual(game.logs);
    });
});

describe('ビュー', () => {
    it('手番の席にだけ myTurn が付き、動かせる手には取れる数が入る。終わると手は空', () => {
        const game = newGame([false, false]);
        const v0 = createGameView(game, 0);
        const v1 = createGameView(game, 1);
        expect(v0.myTurn).toBe(true);
        expect(v1.myTurn).toBe(false);
        expect(v0.moves.length).toBeGreaterThan(0);
        expect(v0.moves[0]).toHaveProperty('capture');
        expect(v0.attackerSeat).toBe(0);
        expect(v0.counts).toEqual({ attackers: 24, defenders: 12 });
        expect(createGameView(game, null).myTurn).toBe(false);
        const done = gameWith(boardOf(11, [[5, 2]], [], [0, 6]), { current: 1 });
        move(done, sq([0, 6]), sq([0, 10]));
        const view = createGameView(done, 0);
        expect(view.over).toBe(true);
        expect(view.moves).toEqual([]);
        expect(view.winSq).toBe(sq([0, 10]));
    });

    it('同じ局面の繰り返しを避けるための局面の印を、最後に取る手があった所から入れる', () => {
        const game = newGame([false, false]);
        expect(createGameView(game, 0).recent).toHaveLength(1);
        move(game, sq([0, 3]), sq([2, 3]));
        move(game, sq([4, 4]), sq([4, 3]));
        expect(createGameView(game, 0).recent).toHaveLength(3);
        expect(game.recentHashes().at(-1)).toBe(positionHash(game.board, ATK));
    });
});

