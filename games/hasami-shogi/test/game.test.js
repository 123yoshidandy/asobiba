import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { FIRST, SECOND, MAX_PLY, GOAL, positionHash } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { newGame, players, gameWith, boardOf, sq, move, snapshot } from './helpers.js';

describe('進行', () => {
    it('先手が先に動かし、交互に動かす。動かした駒は元のマスから消える', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.seatSide(0)).toBe(FIRST);
        expect(game.seatSide(1)).toBe(SECOND);
        move(game, sq([8, 4]), sq([5, 4]));
        expect(game.current).toBe(1);
        expect(game.board[sq([8, 4])]).toBe(0);
        expect(game.board[sq([5, 4])]).toBe(FIRST);
        move(game, sq([0, 2]), sq([3, 2]));
        expect(game.current).toBe(0);
        expect(game.ply).toBe(2);
        expect(game.lastMove).toMatchObject({ seat: 1, from: sq([0, 2]), to: sq([3, 2]), captured: [] });
    });

    it('firstSeat を1にすると、席1が先手で先に動かす', () => {
        const game = newGame([false, false], { firstSeat: 1 });
        expect(game.firstSeat).toBe(1);
        expect(game.current).toBe(1);
        expect(game.seatSide(1)).toBe(FIRST);
        expect(game.applyCommand(0, { type: 'move', from: sq([0, 3]), to: sq([2, 3]) })).toBe(false);
        expect(game.applyCommand(1, { type: 'move', from: sq([8, 3]), to: sq([5, 3]) })).toBe(true);
    });

    it('勝ち方は options.rule（five か all）。知らない値は五枚取り', () => {
        expect(newGame([false, false], { rule: 'all' }).rule).toBe('all');
        expect(newGame([false, false], { rule: 'five' }).rule).toBe('five');
        expect(newGame([false, false], { rule: 'x' }).rule).toBe('five');
        expect(newGame([false, false]).rule).toBe('five');
    });

    it('断る操作は状態を変えない', () => {
        const game = newGame([false, false]);
        const before = snapshot(game);
        const bad = [
            { type: 'pass' }, null, 'move', { type: 'move', from: 999, to: 1 }, { type: 'move', from: '3', to: '5' },
            { type: 'move', from: sq([8, 3]), to: sq([7, 4]) },      // 斜め
            { type: 'move', from: sq([8, 3]), to: sq([8, 4]) },      // ふさがれている
            { type: 'move', from: sq([8, 3]), to: sq([8, 3]) },
            { type: 'move', from: sq([0, 3]), to: sq([2, 3]) },      // 相手の駒
            { type: 'move', from: sq([4, 4]), to: sq([5, 4]) }       // 駒がない
        ];
        bad.forEach(command => expect(game.applyCommand(0, command), JSON.stringify(command)).toBe(false));
        expect(game.applyCommand(1, { type: 'move', from: sq([0, 3]), to: sq([2, 3]) })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('相手の駒を挟んで取る。取られた駒は盤から消え、取った数・記録・ログに残る', () => {
        const game = gameWith(boardOf([[4, 0], [7, 2], [8, 8]], [[4, 1], [0, 0]]), { current: 0 });
        move(game, sq([7, 2]), sq([4, 2]));
        expect(game.board[sq([4, 1])]).toBe(0);
        expect(game.lastMove.captured).toEqual([sq([4, 1])]);
        expect(game.captured).toEqual([1, 0]);
        expect(game.logs.at(-1)).toContain('1枚取る');
        expect(game.pieces()).toEqual([3, 1]);
    });

    it('自分から挟まれる場所へ入っても取られず、そのあとも盤に残る', () => {
        const game = gameWith(boardOf([[5, 2], [8, 8]], [[3, 1], [3, 3], [0, 0]]), { current: 0 });
        move(game, sq([5, 2]), sq([3, 2]));
        expect(game.board[sq([3, 2])]).toBe(FIRST);
        expect(game.captured).toEqual([0, 0]);
    });

    it('五枚取りは、通算5枚取った側の勝ち', () => {
        // 先手がすでに4枚取っている。5枚目を取る
        const game = gameWith(boardOf([[4, 0], [7, 2], [8, 8]], [[4, 1], [0, 0], [0, 4]]), { current: 0 });
        game.captured = [GOAL - 1, 0];
        move(game, sq([7, 2]), sq([4, 2]));
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.winReason).toBe('five');
        expect(game.applyCommand(1, { type: 'move', from: sq([0, 0]), to: sq([1, 0]) })).toBe(false);
    });

    it('一度に取って5枚になっても勝ち（まとめ取り）', () => {
        const game = gameWith(boardOf([[3, 4], [6, 0], [8, 8]], [[3, 1], [3, 2], [3, 3], [0, 0]]), { current: 0 });
        game.captured = [2, 0];
        move(game, sq([6, 0]), sq([3, 0]));
        expect(game.captured[0]).toBe(5);
        expect(game.winner).toBe(0);
    });

    it('全取りは、5枚取っても続き、相手の駒がなくなったら勝ち', () => {
        const game = gameWith(boardOf([[4, 0], [7, 2], [8, 8]], [[4, 1], [0, 0]]), { rule: 'all', current: 0 });
        game.captured = [7, 0];
        move(game, sq([7, 2]), sq([4, 2]));
        expect(game.isOver()).toBe(false);
        // 残りの1枚（角）を、隣の2マスで取る
        const last = gameWith(boardOf([[0, 1], [3, 0], [8, 8]], [[0, 0]]), { rule: 'all', current: 0 });
        move(last, sq([3, 0]), sq([1, 0]));
        expect(last.isOver()).toBe(true);
        expect(last.winner).toBe(0);
        expect(last.winReason).toBe('all');
    });

    it('相手に動かせる駒がなければ、その側の負け', () => {
        // 後手の駒は角の1枚だけで、隣の2マスが先手の駒で動けない。五枚取りでも全取りでもない形でふさぐ
        const board = boardOf([[0, 1], [1, 0], [5, 7]], [[0, 0]]);
        const game = gameWith(board, { rule: 'all', current: 0 });
        game.captured = [0, 0];
        // 先手が動かすと、後手は動けない（取られる手でなく、ふさがれているだけ）
        move(game, sq([5, 7]), sq([5, 8]));
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.winReason).toBe('stuck');
    });

    it('同じ局面が3回出たら引き分け', () => {
        const game = gameWith(boardOf([[8, 3], [8, 7]], [[0, 3], [0, 7]]), { current: 0 });
        game.hashes = [positionHash(game.board, FIRST)];
        game.repeats = new Map([[game.hashes[0], 1]]);
        const loop = [[sq([8, 3]), sq([7, 3])], [sq([0, 3]), sq([1, 3])], [sq([7, 3]), sq([8, 3])], [sq([1, 3]), sq([0, 3])]];
        for (let round = 0; round < 3 && !game.isOver(); round++) loop.forEach(([f, t]) => { if (!game.isOver()) move(game, f, t); });
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBeNull();
        expect(game.winReason).toBe('repeat');
        expect(game.logs.at(-1)).toContain('引き分け');
    });

    it(`${MAX_PLY}手に達したら、取った数が多い側の勝ち。同数は引き分け`, () => {
        const build = (captured) => {
            const game = gameWith(boardOf([[8, 3], [8, 7]], [[0, 3], [0, 7]]), { current: 0 });
            game.ply = MAX_PLY - 1;
            game.captured = captured;
            move(game, sq([8, 3]), sq([8, 4]));
            return game;
        };
        const draw = build([1, 1]);
        expect(draw.winner).toBeNull();
        expect(draw.winReason).toBe('limit');
        expect(build([2, 1]).winner).toBe(0);
        expect(build([1, 3]).winner).toBe(1);
    });
});

describe('ランダムな試合と記録からの再現', () => {
    const randomGame = (rule, seed, firstSeat = 0) => {
        const game = new Game(players([false, false]), { rule, firstSeat });
        const random = createRandom(seed);
        for (let i = 0; i < 400 && !game.isOver(); i++) {
            const moves = game.moves();
            expect(moves.length).toBeGreaterThan(0);
            const m = moves[Math.floor(random() * moves.length)];
            expect(game.applyCommand(game.current, { type: 'move', from: m.from, to: m.to })).toBe(true);
        }
        return game;
    };

    it('ランダムに動かしても、五枚取り・全取りとも矛盾なく進み、記録から同じ状態を再現できる', () => {
        for (const [rule, seed, firstSeat] of [['five', 1, 0], ['five', 2, 1], ['all', 3, 0], ['all', 4, 1]]) {
            const game = randomGame(rule, seed, firstSeat);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const replayed = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(replayed), `${rule} ${seed}`).toBe(snapshot(game));
        }
    });

    it('通らない記録は再現で例外になる', () => {
        expect(() => Game.replay(players([false, false]), {}, [{ playerId: 0, command: { type: 'move', from: 0, to: 1 } }])).toThrow();
    });
});

describe('記録からの再現', () => {
    it('同じ記録から、盤・手番・取った数・ログ・出来事がそっくり同じになる', () => {
        const game = newGame([false, false]);
        move(game, sq([8, 4]), sq([5, 4]));
        move(game, sq([0, 2]), sq([3, 2]));
        move(game, sq([5, 4]), sq([5, 2]));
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
    it('手番の席にだけ myTurn が付き、動かせる手には取れる数が入る。終わると手は空', () => {
        const game = newGame([false, false]);
        const v0 = createGameView(game, 0);
        const v1 = createGameView(game, 1);
        expect(v0.myTurn).toBe(true);
        expect(v1.myTurn).toBe(false);
        expect(v0.moves).toHaveLength(63);
        expect(v0.moves[0]).toHaveProperty('capture');
        expect(v0.firstSeat).toBe(0);
        expect(v0.pieces).toEqual([9, 9]);
        expect(v0.captured).toEqual([0, 0]);
        expect(v0.rule).toBe('five');
        expect(createGameView(game, null).myTurn).toBe(false);
        const done = gameWith(boardOf([[4, 0], [7, 2]], [[4, 1]]), { rule: 'all', current: 0 });
        move(done, sq([7, 2]), sq([4, 2]));
        const view = createGameView(done, 0);
        expect(view.over).toBe(true);
        expect(view.moves).toEqual([]);
        expect(view.winner).toBe(0);
    });

    it('同じ局面の繰り返しを避けるための局面の印を、最後に取る手があった所から入れる', () => {
        const game = newGame([false, false]);
        expect(createGameView(game, 0).recent).toHaveLength(1);
        move(game, sq([8, 4]), sq([5, 4]));
        move(game, sq([0, 2]), sq([3, 2]));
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
