import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { legalMoves, openingRemovals } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { newGame, openedGame, gameWith, boardOf, sq, snapshot, move } from './helpers.js';

const remove = (game, s) => game.applyCommand(game.current, { type: 'remove', sq: s });

describe('最初の2手', () => {
    it('黒の席が先に、真ん中か角の石を取り除く。次に白が、その隣の白の石を取り除く。そのあと黒が動かす', () => {
        const game = newGame([false, false]);
        expect(game.phase).toBe('open1');
        expect(game.current).toBe(0);
        expect(game.moves()).toEqual([]);
        expect(game.removable()).toEqual(openingRemovals(6));
        expect(remove(game, sq([2, 2]))).toBe(true);
        expect(game.phase).toBe('open2');
        expect(game.current).toBe(1);
        expect(game.removable().sort((a, b) => a - b)).toEqual([sq([1, 2]), sq([2, 1]), sq([2, 3]), sq([3, 2])]);
        expect(remove(game, sq([2, 3]))).toBe(true);
        expect(game.phase).toBe('play');
        expect(game.current).toBe(0);
        expect(game.pieces()).toEqual([17, 17]);
        expect(game.moves().length).toBeGreaterThan(0);
    });

    it('firstSeat を1にすると、席1が黒で先に取り除く', () => {
        const game = newGame([false, false], { firstSeat: 1 });
        expect(game.current).toBe(1);
        expect(game.seatSide(1)).toBe(1);
        expect(remove(game, 0)).toBe(true);
        expect(game.current).toBe(0);
    });

    it('取り除けない石・段階に合わない操作・相手の番の操作は断り、状態を変えない', () => {
        const game = newGame([false, false]);
        const before = snapshot(game);
        const bad = [{ type: 'remove', sq: sq([0, 1]) }, { type: 'remove', sq: sq([2, 3]) }, { type: 'remove', sq: 99 }, { type: 'remove', sq: '0' },
            { type: 'move', from: 0, to: 2 }, { type: 'pass' }, null, 'remove'];
        bad.forEach(c => expect(game.applyCommand(0, c), JSON.stringify(c)).toBe(false));
        expect(game.applyCommand(1, { type: 'remove', sq: 0 })).toBe(false);
        expect(snapshot(game)).toBe(before);
        remove(game, 0);
        // 白は、隣でない石や黒の石は取り除けない
        expect(game.applyCommand(1, { type: 'remove', sq: sq([5, 4]) })).toBe(false);
        expect(game.applyCommand(1, { type: 'remove', sq: 7 })).toBe(false);
        expect(game.applyCommand(1, { type: 'remove', sq: 1 })).toBe(true);
    });

    it('8×8 でも同じ（真ん中は (3,3)・(4,4)）', () => {
        const game = newGame([false, false], { size: 8 });
        expect(game.n).toBe(8);
        expect(game.board).toHaveLength(64);
        expect(game.removable()).toEqual(openingRemovals(8));
        expect(remove(game, 3 * 8 + 3)).toBe(true);
    });
});

describe('動かす段階', () => {
    it('飛び越えた石は消え、取った数・記録・ログ・出来事に残る。手番が替わる', () => {
        const game = gameWith(boardOf([[2, 0], [5, 5]], [[2, 1], [2, 3]]));
        move(game, sq([2, 0]), sq([2, 2]));
        expect(game.board[sq([2, 1])]).toBe(0);
        expect(game.board[sq([2, 2])]).toBe(1);
        expect(game.captured).toEqual([1, 0]);
        expect(game.current).toBe(1);
        expect(game.lastMove).toMatchObject({ type: 'move', from: sq([2, 0]), to: sq([2, 2]), captured: [sq([2, 1])] });
        expect(game.logs.at(-1)).toContain('A4→C4');
        expect(game.events.at(-1)).toMatchObject({ type: 'move', seat: 0 });
        expect(game.commands.at(-1)).toEqual({ playerId: 0, command: { type: 'move', from: sq([2, 0]), to: sq([2, 2]) } });
    });

    it('続けて2個飛び越える手も1手。途中で止まる手もできる', () => {
        const board = boardOf([[2, 0], [5, 5]], [[2, 1], [2, 3], [0, 5]]);
        const far = gameWith(board);
        move(far, sq([2, 0]), sq([2, 4]));
        expect(far.captured[0]).toBe(2);
        expect(far.pieces()).toEqual([2, 1]);
        const near = gameWith(board);
        move(near, sq([2, 0]), sq([2, 2]));
        expect(near.captured[0]).toBe(1);
    });

    it('断る操作は状態を変えない（相手の石・飛べない先・相手の番・終了後）', () => {
        const game = gameWith(boardOf([[2, 0], [5, 5]], [[2, 1], [0, 3]]));
        const before = snapshot(game);
        const bad = [[0, { type: 'move', from: sq([2, 1]), to: sq([2, 3]) }], [0, { type: 'move', from: sq([2, 0]), to: sq([2, 3]) }], [0, { type: 'move', from: sq([2, 0]), to: sq([3, 0]) }],
            [1, { type: 'move', from: sq([2, 1]), to: sq([2, 3]) }], [0, { type: 'move', from: -1, to: 3 }], [0, { type: 'move', from: 'a', to: 3 }], [0, { type: 'remove', sq: sq([2, 1]) }]];
        bad.forEach(([seat, c]) => expect(game.applyCommand(seat, c), JSON.stringify(c)).toBe(false));
        expect(snapshot(game)).toBe(before);
    });

    it('次の手番の側に動ける手がなければ、動かした側の勝ち（引き分けはない）', () => {
        // 黒 (2,0) が (2,1) を飛び越えると、白は (0,3) だけで、飛べる相手の石がない
        const game = gameWith(boardOf([[2, 0], [5, 5]], [[2, 1], [0, 3]]));
        move(game, sq([2, 0]), sq([2, 2]));
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.winReason).toBe('stuck');
        expect(game.actors()).toEqual([]);
        expect(game.applyCommand(1, { type: 'move', from: 0, to: 2 })).toBe(false);
        expect(game.logs.at(-1)).toContain('勝ち');
    });

    it('白が動かして黒を動けなくしても、白の勝ち', () => {
        const game = gameWith(boardOf([[2, 1], [5, 5]], [[2, 2], [2, 4]]), { current: 1 });
        // 白 (2,2) が (2,1) を飛び越えて (2,0) へ。黒は (5,5) だけで動けない
        move(game, sq([2, 2]), sq([2, 0]));
        expect(game.winner).toBe(1);
    });

    it('黒の席が1でも、黒が先に動かし、黒の石は黒', () => {
        const game = openedGame([false, false], { firstSeat: 1 });
        expect(game.current).toBe(1);
        expect(game.seatSide(1)).toBe(1);
        const m = game.moves()[0];
        expect(game.board[m.from]).toBe(1);
    });
});

describe('ランダムな試合と記録からの再現', () => {
    const playRandom = (seed, size) => {
        const random = createRandom(seed);
        const game = newGame([false, false], { size, firstSeat: seed % 2 });
        for (let i = 0; i < 300 && !game.isOver(); i++) {
            const options = game.phase === 'play' ? game.moves().map(m => ({ type: 'move', from: m.from, to: m.to })) : game.removable().map(s => ({ type: 'remove', sq: s }));
            expect(options.length).toBeGreaterThan(0);
            expect(game.applyCommand(game.current, options[Math.floor(random() * options.length)])).toBe(true);
        }
        return game;
    };

    it('ランダムに動かしても矛盾なく最後まで進み、必ず勝負がつく（6×6・8×8）', () => {
        for (let seed = 1; seed <= 20; seed++) {
            const game = playRandom(seed, seed % 2 ? 6 : 8);
            expect(game.isOver(), `seed ${seed}`).toBe(true);
            expect(game.winner).not.toBeNull();
            // 負けた側は動けない
            expect(legalMoves(game.board, game.seatSide(1 - game.winner), game.n)).toEqual([]);
        }
    });

    it('通らない記録は再現で例外になる', () => {
        expect(() => Game.replay([{ name: 'a' }, { name: 'b' }], {}, [{ playerId: 0, command: { type: 'move', from: 0, to: 2 } }])).toThrow();
    });
});

describe('記録からの再現', () => {
    it('同じ記録から、盤・手番・取った数・ログ・出来事がそっくり同じになる', () => {
        for (const size of [6, 8]) {
            const game = newGame([false, false], { size });
            const random = createRandom(7 + size);
            for (let i = 0; i < 12 && !game.isOver(); i++) {
                const cmd = game.phase === 'play' ? (m => ({ type: 'move', from: m.from, to: m.to }))(game.moves()[Math.floor(random() * game.moves().length)]) : { type: 'remove', sq: game.removable()[0] };
                game.applyCommand(game.current, cmd);
            }
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const copy = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(copy)).toBe(snapshot(game));
        }
    });

    it('途中までの記録でも、その手数の局面になる', () => {
        const game = openedGame();
        const saved = game.persist();
        const half = Game.replay(saved.players, saved.options, saved.commands.slice(0, 1));
        expect(half.phase).toBe('open2');
        expect(half.ply).toBe(1);
    });
});

describe('ビュー', () => {
    it('取り除く段階は removable、動かす段階は moves（飛び越える数つき）が入る。終わると空', () => {
        const game = newGame([false, false]);
        let view = createGameView(game, 0);
        expect(view.removable).toEqual(openingRemovals(6));
        expect(view.moves).toEqual([]);
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 1).myTurn).toBe(false);
        remove(game, sq([2, 2]));
        remove(game, sq([2, 3]));
        view = createGameView(game, 0);
        expect(view.removable).toEqual([]);
        expect(view.moves.length).toBeGreaterThan(0);
        expect(view.moves.every(m => m.capture >= 1)).toBe(true);
        expect(view.pieces).toEqual([17, 17]);
        expect(view.size).toBe(6);
        view.board[3] = 5;
        expect(game.board[3]).not.toBe(5);
    });
});
