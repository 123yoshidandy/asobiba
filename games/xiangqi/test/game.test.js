import { describe, it, expect } from 'vitest';
import Game, { NO_CAPTURE_LIMIT } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { RED, BLACK, KING, ROOK, HORSE, PAWN, startBoard, piece, legalMoves } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { newGame, players, gameWith, boardOf, sq, move, snapshot } from './helpers.js';

describe('進行', () => {
    it('赤が先手で、交互に動かす。動かした駒は元のマスから消える', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.seatSide(0)).toBe(RED);
        move(game, sq(6, 4), sq(5, 4));
        expect(game.current).toBe(1);
        expect(game.board[sq(6, 4)]).toBe(0);
        expect(game.board[sq(5, 4)]).toBe(piece(PAWN, RED));
        move(game, sq(3, 4), sq(4, 4));
        expect(game.current).toBe(0);
        expect(game.ply).toBe(2);
        expect(game.lastMove).toMatchObject({ seat: 1, from: sq(3, 4), to: sq(4, 4), capture: 0, check: false });
        expect(game.logs.at(-1)).toContain('卒');
    });

    it('firstSeat を1にすると、席1が赤で先に動かす', () => {
        const game = newGame([false, false], { firstSeat: 1 });
        expect(game.redSeat).toBe(1);
        expect(game.current).toBe(1);
        expect(game.seatSide(1)).toBe(RED);
        expect(game.applyCommand(0, { type: 'move', from: sq(3, 4), to: sq(4, 4) })).toBe(false);
        expect(game.applyCommand(1, { type: 'move', from: sq(6, 4), to: sq(5, 4) })).toBe(true);
    });

    it('通らない操作は断り、状態を変えない', () => {
        const game = newGame([false, false]);
        const before = snapshot(game);
        const bad = [null, 'move', { type: 'pass' }, { type: 'move' }, { type: 'move', from: 999, to: 1 }, { type: 'move', from: '60', to: '50' },
            { type: 'move', from: 1.5, to: 2 }, { type: 'move', from: sq(3, 4), to: sq(4, 4) },   // 相手の駒
            { type: 'move', from: sq(4, 4), to: sq(5, 4) },                                       // 空き
            { type: 'move', from: sq(6, 4), to: sq(4, 4) },                                       // 動けない先
            { type: 'move', from: sq(9, 0), to: sq(8, 1) }];
        bad.forEach(command => {
            expect(game.applyCommand(0, command), JSON.stringify(command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        // 相手の番
        expect(game.applyCommand(1, { type: 'move', from: sq(3, 4), to: sq(4, 4) })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('駒を取る：取られた駒は盤から消え、取った駒がそのマスに入る', () => {
        const board = boardOf([[KING, RED, 9, 3], [KING, BLACK, 0, 5], [ROOK, RED, 5, 0], [HORSE, BLACK, 5, 7]]);
        const game = gameWith(board);
        move(game, sq(5, 0), sq(5, 7));
        expect(game.board[sq(5, 7)]).toBe(piece(ROOK, RED));
        expect(game.board[sq(5, 0)]).toBe(0);
        expect(game.lastMove.capture).toBe(piece(HORSE, BLACK));
        expect(game.sinceCapture).toBe(0);
        expect(game.logs.at(-1)).toContain('を取る');
    });

    it('王手をかけると、記録・出来事・ビューに出る。王手のとき、外せない手は断る', () => {
        const board = boardOf([[KING, RED, 9, 3], [KING, BLACK, 0, 4], [ROOK, RED, 5, 5], [PAWN, BLACK, 3, 7]]);
        const game = gameWith(board);
        move(game, sq(5, 5), sq(5, 4));
        expect(game.lastMove.check).toBe(true);
        expect(game.logs.at(-1)).toContain('王手');
        expect(game.events.at(-1)).toMatchObject({ type: 'move', check: true });
        expect(game.inCheck()).toBe(true);
        expect(game.checkSquare()).toBe(sq(0, 4));
        expect(createGameView(game, 1).checkSq).toBe(sq(0, 4));
        // 卒を動かしても王手は外れない
        expect(game.applyCommand(1, { type: 'move', from: sq(3, 7), to: sq(4, 7) })).toBe(false);
        expect(game.lastError).toContain('王手');
        // 動き先の候補（ビューの moves）にも、王手を外せる手しか出ない
        const moves = createGameView(game, 1).moves;
        expect(moves.length).toBeGreaterThan(0);
        expect(moves.every(m => m.from === sq(0, 4))).toBe(true);
    });
});

describe('終わり方', () => {
    it('詰み：王手を外せなければ、動かした側の勝ち', () => {
        const board = boardOf([[KING, BLACK, 0, 4], [KING, RED, 9, 3], [ROOK, RED, 1, 8], [ROOK, RED, 5, 0]]);
        const game = gameWith(board);
        move(game, sq(5, 0), sq(0, 0));
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.endReason).toBe('mate');
        expect(game.moves()).toEqual([]);
        expect(game.applyCommand(1, { type: 'move', from: sq(0, 4), to: sq(0, 3) })).toBe(false);
        expect(game.events.at(-1)).toMatchObject({ type: 'end', winner: 0, reason: 'mate' });
    });

    it('動ける手がなければ、王手でなくても負け（ステイルメイトは負け）', () => {
        const board = boardOf([[KING, BLACK, 0, 4], [KING, RED, 9, 3], [ROOK, RED, 1, 8], [ROOK, RED, 5, 3], [ROOK, RED, 6, 5]]);
        const game = gameWith(board);
        move(game, sq(6, 5), sq(5, 5));
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.endReason).toBe('stalemate');
        expect(game.checkSquare()).toBe(-1);
    });

    it('千日手：同じ局面が3回出たら引き分け', () => {
        const board = boardOf([[KING, RED, 9, 3], [KING, BLACK, 0, 5], [ROOK, RED, 5, 0], [ROOK, BLACK, 4, 8]]);
        const game = gameWith(board);
        const cycle = [[sq(5, 0), sq(6, 0)], [sq(4, 8), sq(3, 8)], [sq(6, 0), sq(5, 0)], [sq(3, 8), sq(4, 8)]];
        for (let lap = 0; lap < 2; lap++) cycle.forEach(([from, to]) => move(game, from, to));
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(null);
        expect(game.endReason).toBe('repeat');
        expect(game.ply).toBe(8);
    });

    it('同じ局面が2回までなら続く。手番が違えば別の局面', () => {
        const board = boardOf([[KING, RED, 9, 3], [KING, BLACK, 0, 5], [ROOK, RED, 5, 0], [ROOK, BLACK, 4, 8]]);
        const game = gameWith(board);
        const cycle = [[sq(5, 0), sq(6, 0)], [sq(4, 8), sq(3, 8)], [sq(6, 0), sq(5, 0)], [sq(3, 8), sq(4, 8)]];
        cycle.forEach(([from, to]) => move(game, from, to));
        expect(game.isOver()).toBe(false);
        expect(game.countOf(game.board, RED)).toBe(2);
        expect(game.countOf(game.board, BLACK)).toBe(0);
    });

    it('連続王手の千日手：王手をかけ続けた側（王手を逃げ続けた側ではなく）の負け', () => {
        const board = boardOf([[KING, BLACK, 0, 4], [KING, RED, 9, 3], [ROOK, RED, 5, 5]]);
        const game = gameWith(board);
        const cycle = [[sq(5, 5), sq(5, 4)], [sq(0, 4), sq(0, 5)], [sq(5, 4), sq(5, 5)], [sq(0, 5), sq(0, 4)]];
        for (let lap = 0; lap < 2; lap++) cycle.forEach(([from, to]) => move(game, from, to));
        expect(game.isOver()).toBe(true);
        expect(game.endReason).toBe('perpetual');
        expect(game.winner).toBe(1);
    });

    it('駒を取らないまま120手が過ぎたら引き分け', () => {
        const board = boardOf([[KING, RED, 9, 3], [KING, BLACK, 0, 5], [ROOK, RED, 5, 0], [ROOK, BLACK, 4, 8]]);
        const game = gameWith(board);
        game.sinceCapture = NO_CAPTURE_LIMIT - 1;
        move(game, sq(5, 0), sq(6, 0));
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(null);
        expect(game.endReason).toBe('norun');
    });
});

describe('ビュー', () => {
    it('盤は公開。動かせる手が入り、自分の番かどうかが分かる。元のゲームには影響しない', () => {
        const game = newGame([false, false]);
        const view = createGameView(game, 0);
        expect(view.board).toEqual(game.board);
        expect(view.moves).toHaveLength(44);
        expect(view.myTurn).toBe(true);
        expect(view.checkSq).toBe(-1);
        expect(createGameView(game, 1).myTurn).toBe(false);
        expect(createGameView(game, null).myTurn).toBe(false);
        view.board[0] = 0;
        expect(game.board[0]).not.toBe(0);
    });

    it('ログは since 以降だけを返す', () => {
        const game = newGame([false, false]);
        move(game, sq(6, 4), sq(5, 4));
        move(game, sq(3, 4), sq(4, 4));
        const view = createGameView(game, 0, { since: 1 });
        expect(view.logs).toHaveLength(1);
        expect(view.logCount).toBe(2);
    });
});

describe('記録からの再現', () => {
    // 乱数で最後まで（または一定の手数まで）指す
    const playRandom = (seed, firstSeat, maxPlies = 150) => {
        const random = createRandom(seed);
        const game = new Game(players([false, false]), { firstSeat });
        while (!game.isOver() && game.ply < maxPlies) {
            const moves = legalMoves(game.board, game.seatSide(game.current));
            const m = moves[Math.floor(random() * moves.length)];
            game.applyCommand(game.current, { type: 'move', from: m.from, to: m.to });
        }
        return game;
    };

    it('操作の記録から、同じ局面（盤・手番・ログ・勝敗）を再現できる', () => {
        for (const [seed, firstSeat] of [[1, 0], [2, 1], [3, 0]]) {
            const game = playRandom(seed, firstSeat);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const replayed = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(replayed)).toBe(snapshot(game));
        }
    });

    it('記録には、余計な項目を入れない', () => {
        const game = newGame([false, false]);
        game.applyCommand(0, { type: 'move', from: sq(6, 4), to: sq(5, 4), extra: 'x' });
        expect(game.commands[0].command).toEqual({ type: 'move', from: sq(6, 4), to: sq(5, 4) });
    });

    it('再現できない記録は、例外にする', () => {
        const game = newGame([false, false]);
        expect(() => Game.replay(game.persist().players, {}, [{ playerId: 0, command: { type: 'move', from: sq(3, 4), to: sq(4, 4) } }])).toThrow();
    });

    it('千日手・詰みの局面を、記録から再現しても同じ結果になる', () => {
        // 乱数で指した試合のうち、終局したものを探して確かめる
        let ended = null;
        for (let seed = 1; seed <= 30 && !ended; seed++) {
            const game = playRandom(seed, 0, 400);
            if (game.isOver()) ended = game;
        }
        expect(ended).toBeTruthy();
        const replayed = Game.replay(ended.players, ended.options, ended.commands);
        expect(replayed.winner).toBe(ended.winner);
        expect(replayed.endReason).toBe(ended.endReason);
    }, 120000);
});

describe('通しの対局', () => {
    it('初期局面から、乱数の手で何手か指しても、将は常に2つ盤にあり、動ける手がある間は続く', () => {
        const random = createRandom(9);
        const game = newGame([false, false]);
        for (let i = 0; i < 80 && !game.isOver(); i++) {
            const moves = game.moves();
            expect(moves.length).toBeGreaterThan(0);
            const m = moves[Math.floor(random() * moves.length)];
            game.applyCommand(game.current, { type: 'move', from: m.from, to: m.to });
            expect(game.board.filter(p => p === piece(KING, RED)).length).toBe(1);
            expect(game.board.filter(p => p === piece(KING, BLACK)).length).toBe(1);
        }
    });

    it('始めの局面は、startBoard と同じ', () => {
        expect(newGame([false, false]).board).toEqual(startBoard());
    });

});
