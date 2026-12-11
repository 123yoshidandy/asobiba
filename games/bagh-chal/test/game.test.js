import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { GOAT_SIDE, TIGER_SIDE, GOATS_TOTAL, CAPTURE_WIN } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { newGame, boardOf, gameWith, sq, place, move, snapshot } from './helpers.js';

describe('進行', () => {
    it('ヤギが先手。手元に20頭、トラは四隅。ヤギは置く手だけ', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.seatSide(0)).toBe(GOAT_SIDE);
        expect(game.seatSide(1)).toBe(TIGER_SIDE);
        expect(game.inHand).toBe(GOATS_TOTAL);
        expect(game.moves()).toHaveLength(21);
        expect(game.moves().every(m => m.kind === 'place')).toBe(true);
        // 置く期間は、動かす操作は通らない
        expect(game.applyCommand(0, { type: 'move', from: 0, to: 1 })).toBe(false);
    });

    it('置く→トラが動く→置く…と交代する。手元が減り、記録に残る', () => {
        const game = newGame([false, false]);
        place(game, [2, 2]);
        expect([game.current, game.inHand, game.ply]).toEqual([1, 19, 1]);
        move(game, [0, 0], [0, 1]);
        expect([game.current, game.inHand, game.ply]).toEqual([0, 19, 2]);
        expect(game.commands).toEqual([{ playerId: 0, command: { type: 'place', to: 12 } }, { playerId: 1, command: { type: 'move', from: 0, to: 1 } }]);
        expect(game.logs[0]).toContain('C3にヤギを置く');
    });

    it('先手の席は firstSeat で決まる', () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }], { firstSeat: 1 });
        expect([game.goatSeat, game.current]).toEqual([1, 1]);
        expect(game.applyCommand(0, { type: 'place', to: 12 })).toBe(false);
        expect(game.applyCommand(1, { type: 'place', to: 12 })).toBe(true);
    });

    it('ルール違反の操作は断り、状態を変えない', () => {
        const game = newGame([false, false]);
        const before = snapshot(game);
        [null, 'place', { type: 'pass' }, { type: 'place', to: 99 }, { type: 'place', to: '3' }, { type: 'place', to: 0 }, { type: 'place', to: 1.5 }, { type: 'move', from: 0, to: 1 }].forEach(command => {
            expect(game.applyCommand(0, command), JSON.stringify(command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(game.applyCommand(1, { type: 'place', to: 12 })).toBe(false); // 相手の番
        expect(snapshot(game)).toBe(before);
    });

    it('ヤギを20頭置き終えたら、ヤギの番は「動かす」手だけになる', () => {
        let reached = 0;
        for (let seed = 1; seed <= 12; seed++) {
            const rand = createRandom(seed);
            const game = newGame([false, false]);
            while (game.inHand > 0 && !game.isOver()) {
                const moves = game.moves();
                const m = moves[Math.floor(rand() * moves.length)];
                game.applyCommand(game.current, m.kind === 'place' ? { type: 'place', to: m.to } : { type: 'move', from: m.from, to: m.to });
            }
            // 最後の1頭を置いたあとはトラの番。トラが1手動かして、ヤギの番に戻す
            if (!game.isOver() && game.current === 1) {
                const m = game.moves()[0];
                game.applyCommand(1, { type: 'move', from: m.from, to: m.to });
            }
            if (game.isOver() || game.current !== 0) continue;
            reached++;
            expect(game.inHand).toBe(0);
            expect(game.captured + game.goatsOnBoard()).toBe(GOATS_TOTAL);
            expect(game.moves().length).toBeGreaterThan(0);
            expect(game.moves().every(m => m.kind === 'move')).toBe(true);
            expect(game.applyCommand(0, { type: 'place', to: game.board.indexOf(0) })).toBe(false);
        }
        expect(reached).toBeGreaterThan(0);
    });
});

describe('取りと勝ち', () => {
    it('トラが飛び越えると、そのヤギが盤から消える。取った数が増える', () => {
        const game = gameWith(boardOf([[2, 3], [4, 4]], [[2, 2]]), { current: 1, inHand: 0 });
        move(game, [2, 2], [2, 4]);
        expect(game.board[sq([2, 3])]).toBe(0);
        expect(game.captured).toBe(1);
        expect(game.lastMove.captured).toEqual([sq([2, 3])]);
        expect(game.logs.at(-1)).toContain('ヤギを取る');
    });

    it('5頭目を取ると、トラの勝ち', () => {
        const game = gameWith(boardOf([[2, 3], [4, 4]], [[2, 2]]), { current: 1, inHand: 3, captured: CAPTURE_WIN - 1 });
        move(game, [2, 2], [2, 4]);
        expect(game.isOver()).toBe(true);
        expect([game.winner, game.winReason, game.winSq]).toEqual([1, 'captured', sq([2, 3])]);
        expect(game.applyCommand(0, { type: 'place', to: 0 })).toBe(false);
    });

    it('トラがすべて動けなくなったら、ヤギの勝ち', () => {
        // トラ (0,0) は (0,1)(1,0)(1,1) と、その向こうが埋まっている。ヤギが最後の1頭 (2,2) を置くと動けない
        const board = boardOf([[0, 1], [1, 0], [1, 1], [0, 2], [2, 0]], [[0, 0]]);
        board[sq([0, 4])] = 2; board[sq([4, 0])] = 2; board[sq([4, 4])] = 2;
        // ほかのトラも囲む
        for (const p of [[0, 3], [1, 4], [1, 3], [0, 2], [3, 0], [3, 1], [4, 1], [2, 0], [3, 4], [3, 3], [4, 3], [2, 4], [2, 3], [4, 2]]) board[sq(p)] = 1;
        board[sq([2, 2])] = 0;
        const game = gameWith(board, { current: 0, inHand: 1 });
        place(game, [2, 2]);
        expect(game.isOver()).toBe(true);
        expect([game.winner, game.winReason]).toEqual([0, 'trapped']);
    });

    it('置き終えたあと、ヤギが動かせなくなったら、トラの勝ち', () => {
        // ヤギ1頭が (0,0) のそばで、動き先がすべてふさがっている。トラが動いて、ヤギの番に動ける手がなくなる
        const board = boardOf([[0, 0], [0, 1]], [[1, 0], [1, 1], [0, 2], [2, 4]]);
        const game = gameWith(board, { current: 1, inHand: 0 });
        // トラ (2,4) が (1,4) へ動いても、(0,0) と (0,1) のヤギは (1,0)(1,1)(0,2) のトラでふさがれたまま
        move(game, [2, 4], [1, 4]);
        expect(game.isOver()).toBe(true);
        expect([game.winner, game.winReason]).toEqual([1, 'stuck']);
    });
});

describe('引き分け', () => {
    it('同じ局面（盤・手番・手元）が3回になったら引き分け', () => {
        const game = gameWith(boardOf([[1, 1], [3, 3]], [[0, 0], [0, 4], [4, 0], [4, 4]]), { current: 0, inHand: 0 });
        // ヤギ (1,1)↔(1,2)、トラ (0,0)↔(0,1) を往復
        for (let i = 0; i < 2; i++) {
            move(game, [1, 1], [1, 2]);
            move(game, [0, 0], [0, 1]);
            move(game, [1, 2], [1, 1]);
            move(game, [0, 1], [0, 0]);
        }
        expect(game.isOver()).toBe(true);
        expect([game.winner, game.winReason]).toEqual([null, 'repeat']);
    });

    it('置いている間や、駒を取ったあとの局面は、繰り返しにならない', () => {
        const game = newGame([false, false]);
        place(game, [2, 2]);
        move(game, [0, 0], [0, 1]);
        place(game, [2, 3]);
        move(game, [0, 1], [0, 0]);
        expect(game.isOver()).toBe(false);
        expect(Object.keys(game.repeatCounts()).length).toBe(game.positions.size);
    });
});

describe('記録からの再現', () => {
    it('CPU どうしの対局を、記録から同じ状態に再現できる', () => {
        const rand = createRandom(11);
        const game = newGame([false, false]);
        for (let i = 0; i < 250 && !game.isOver(); i++) {
            const moves = game.moves();
            const m = moves[Math.floor(rand() * moves.length)];
            game.applyCommand(game.current, m.kind === 'place' ? { type: 'place', to: m.to } : { type: 'move', from: m.from, to: m.to });
        }
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
        expect(again.board).toEqual(game.board);
    });

    it('再現できない記録は例外になる', () => {
        expect(() => Game.replay([{ name: 'A' }, { name: 'B' }], {}, [{ playerId: 0, command: { type: 'move', from: 0, to: 1 } }])).toThrow();
    });
});
