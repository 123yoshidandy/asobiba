import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { FIRST, SECOND, MAX_PLY, DEN, RAT, CAT, DOG, LION, TIGER, ELEPHANT, LEOPARD, WOLF, makePiece, positionHash } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { newGame, players, gameWith, boardOf, sq, move, snapshot } from './helpers.js';

describe('進行', () => {
    it('先手が先に動かし、交互に動かす。動かした駒は元のマスから消える', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.seatSide(0)).toBe(FIRST);
        expect(game.seatSide(1)).toBe(SECOND);
        move(game, sq([7, 5]), sq([6, 5]));
        expect(game.current).toBe(1);
        expect(game.board[sq([7, 5])]).toBe(0);
        expect(game.board[sq([6, 5])]).toBe(makePiece(FIRST, DOG));
        move(game, sq([1, 5]), sq([2, 5]));
        expect(game.current).toBe(0);
        expect(game.ply).toBe(2);
        expect(game.lastMove).toMatchObject({ seat: 1, from: sq([1, 5]), to: sq([2, 5]), captured: 0 });
    });

    it('firstSeat を1にすると、席1が先手で先に動かす', () => {
        const game = newGame([false, false], { firstSeat: 1 });
        expect(game.firstSeat).toBe(1);
        expect(game.current).toBe(1);
        expect(game.seatSide(1)).toBe(FIRST);
        expect(game.applyCommand(0, { type: 'move', from: sq([1, 5]), to: sq([2, 5]) })).toBe(false);
        expect(game.applyCommand(1, { type: 'move', from: sq([7, 5]), to: sq([6, 5]) })).toBe(true);
    });

    it('断る操作は状態を変えない', () => {
        const game = newGame([false, false]);
        const before = snapshot(game);
        const bad = [
            { type: 'pass' }, null, 'move', { type: 'move', from: 999, to: 1 }, { type: 'move', from: '3', to: '5' },
            { type: 'move', from: sq([7, 5]), to: sq([6, 4]) },      // 斜め
            { type: 'move', from: sq([7, 5]), to: sq([4, 5]) },      // 遠い
            { type: 'move', from: sq([7, 5]), to: sq([7, 5]) },
            { type: 'move', from: sq([2, 0]), to: sq([3, 0]) },      // 相手の駒
            { type: 'move', from: sq([4, 3]), to: sq([5, 3]) },      // 駒がない
            { type: 'move', from: sq([6, 2]), to: sq([5, 2]) }       // 川（オオカミは入れない）
        ];
        bad.forEach(command => {
            expect(game.applyCommand(0, command), JSON.stringify(command)).toBe(false);
        });
        expect(game.applyCommand(1, { type: 'move', from: sq([1, 5]), to: sq([2, 5]) })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('相手の駒を取ると、盤から消え、取った数・記録・ログに残る', () => {
        const game = gameWith(boardOf([[4, 0, 1, WOLF], [4, 3, 1, DOG], [3, 0, 2, CAT], [0, 6, 2, TIGER]]), { current: 0 });
        move(game, sq([4, 0]), sq([3, 0]));
        expect(game.board[sq([3, 0])]).toBe(makePiece(FIRST, WOLF));
        expect(game.lastMove).toMatchObject({ captured: CAT, from: sq([4, 0]), to: sq([3, 0]) });
        expect(game.captured).toEqual([1, 0]);
        expect(game.pieces()).toEqual([2, 1]);
        expect(game.logs.at(-1)).toContain('ネコを取る');
        expect(game.events.at(-1)).toMatchObject({ type: 'move', captured: CAT });
    });

    it('取れない駒（強い駒）の上へは動かせない', () => {
        const game = gameWith(boardOf([[4, 0, 1, CAT], [3, 0, 2, LEOPARD]]), { current: 0 });
        expect(game.applyCommand(0, { type: 'move', from: sq([4, 0]), to: sq([3, 0]) })).toBe(false);
    });
});

describe('勝敗', () => {
    it('相手の巣に入ったら勝ち', () => {
        const game = gameWith(boardOf([[1, 3, 1, DOG], [8, 0, 2, CAT]]), { current: 0 });
        move(game, sq([1, 3]), DEN[2]);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.winReason).toBe('den');
        expect(game.actors()).toEqual([]);
        expect(game.applyCommand(1, { type: 'move', from: sq([8, 0]), to: sq([7, 0]) })).toBe(false);
    });

    it('後手も、先手の巣に入れば勝ち。自分の巣には入れない', () => {
        const game = gameWith(boardOf([[7, 3, 2, RAT], [0, 0, 1, CAT]]), { current: 1 });
        move(game, sq([7, 3]), DEN[1]);
        expect(game.winner).toBe(1);
        expect(game.winReason).toBe('den');
        const own = gameWith(boardOf([[7, 3, 1, RAT], [0, 0, 2, CAT]]), { current: 0 });
        expect(own.applyCommand(0, { type: 'move', from: sq([7, 3]), to: DEN[1] })).toBe(false);
    });

    it('相手の駒をすべて取ったら勝ち', () => {
        const game = gameWith(boardOf([[2, 0, 1, TIGER], [2, 1, 2, DOG], [8, 6, 1, CAT]]), { current: 0 });
        move(game, sq([2, 0]), sq([2, 1]));
        expect(game.winner).toBe(0);
        expect(game.winReason).toBe('all');
    });

    it('次に動かせる駒がない側は負け', () => {
        // 後手のネコ (0,0) は、前 (1,0) と横 (0,1) が先手の駒でふさがれている（取れない強い駒）
        const game = gameWith(boardOf([[1, 1, 1, LEOPARD], [0, 2, 1, LION], [1, 0, 1, ELEPHANT], [0, 1, 1, TIGER], [8, 6, 1, DOG], [0, 0, 2, CAT]]), { current: 0 });
        move(game, sq([8, 6]), sq([7, 6]));
        expect(game.winner).toBe(0);
        expect(game.winReason).toBe('stuck');
    });

    it('同じ局面が3回出たら引き分け', () => {
        const game = gameWith(boardOf([[8, 0, 1, DOG], [0, 6, 2, DOG]]), { current: 0 });
        const seq = [[sq([8, 0]), sq([7, 0])], [sq([0, 6]), sq([1, 6])], [sq([7, 0]), sq([8, 0])], [sq([1, 6]), sq([0, 6])]];
        for (let lap = 0; lap < 3 && !game.isOver(); lap++) seq.forEach(([from, to]) => { if (!game.isOver()) move(game, from, to); });
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(null);
        expect(game.winReason).toBe('repeat');
    });

    it(`${MAX_PLY}手に達したら、残った駒の強さの合計が多い側の勝ち。同じなら引き分け`, () => {
        const strong = gameWith(boardOf([[8, 0, 1, LION], [0, 6, 2, CAT]]), { current: 0 });
        strong.ply = MAX_PLY - 1;
        move(strong, sq([8, 0]), sq([7, 0]));
        expect(strong.winner).toBe(0);
        expect(strong.winReason).toBe('limit');
        const even = gameWith(boardOf([[8, 0, 1, CAT], [0, 6, 2, CAT]]), { current: 0 });
        even.ply = MAX_PLY - 1;
        move(even, sq([8, 0]), sq([7, 0]));
        expect(even.winner).toBe(null);
        expect(even.winReason).toBe('limit');
    });
});

// 無作為に動かして最後まで進める
function playRandom(seed, firstSeat = 0) {
    const random = createRandom(seed);
    const game = new Game(players([false, false]), { firstSeat });
    let steps = 0;
    while (!game.isOver() && steps++ < 600) {
        const moves = game.moves();
        const m = moves[Math.floor(random() * moves.length)];
        expect(game.applyCommand(game.current, { type: 'move', from: m.from, to: m.to })).toBe(true);
    }
    return game;
}

describe('ランダムな試合と記録からの再現', () => {
    it('ランダムに動かしても、矛盾なく最後まで進み、記録から同じ状態を再現できる', () => {
        for (let seed = 1; seed <= 12; seed++) {
            const game = playRandom(seed, seed % 2);
            expect(game.isOver(), `seed ${seed}`).toBe(true);
            const again = Game.replay(game.players, { firstSeat: seed % 2 }, game.commands);
            expect(snapshot(again)).toBe(snapshot(game));
        }
    });

    it('通らない記録は再現で例外になる', () => {
        expect(() => Game.replay(players([false, false]), {}, [{ playerId: 0, command: { type: 'move', from: 0, to: 1 } }])).toThrow();
    });
});

describe('記録からの再現', () => {
    it('同じ記録から、盤・手番・取った数・ログ・出来事がそっくり同じになる', () => {
        const game = playRandom(7);
        const { players: ps, options, commands } = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(ps, options, commands);
        expect(snapshot(again)).toBe(snapshot(game));
        expect(again.logs).toEqual(game.logs);
        expect(again.events).toEqual(game.events);
        expect(again.captured).toEqual(game.captured);
    });

    it('途中までの記録でも、その手数の局面になる', () => {
        const game = playRandom(3);
        const part = game.commands.slice(0, 11);
        const again = Game.replay(game.players, game.options, part);
        expect(again.ply).toBe(11);
        expect(again.isOver()).toBe(false);
        expect(again.current).toBe(game.seatSide(0) === FIRST ? 1 : 0);
    });
});

describe('ビュー', () => {
    it('手番の席にだけ myTurn が付き、動かせる手には取れる駒の種類が入る。終わると手は空', () => {
        const game = gameWith(boardOf([[2, 0, 1, WOLF], [2, 1, 2, CAT], [8, 6, 1, DOG]]), { current: 0 });
        const mine = createGameView(game, 0);
        const theirs = createGameView(game, 1);
        expect(mine.myTurn).toBe(true);
        expect(theirs.myTurn).toBe(false);
        expect(mine.moves.find(m => m.to === sq([2, 1])).capture).toBe(CAT);
        expect(mine.board).toHaveLength(63);
        expect(mine.pieces).toEqual([2, 1]);
        move(game, sq([2, 0]), sq([2, 1]));
        const over = createGameView(game, 0);
        expect(over.over).toBe(true);
        expect(over.moves).toEqual([]);
        expect(over.winner).toBe(0);
        expect(over.winReason).toBe('all');
    });

    it('同じ局面の繰り返しを避けるための局面の印を、最後に取る手があった所から入れる', () => {
        const game = gameWith(boardOf([[8, 0, 1, DOG], [0, 6, 2, DOG]]), { current: 0 });
        game.hashes = [positionHash(game.board, FIRST)];
        game.repeats = new Map([[game.hashes[0], 1]]);
        move(game, sq([8, 0]), sq([7, 0]));
        const view = createGameView(game, 1);
        expect(view.recent).toHaveLength(2);
        expect(view.recent.at(-1)).toBe(positionHash(game.board, SECOND));
    });
});
