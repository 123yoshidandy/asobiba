import { describe, it, expect } from 'vitest';
import Game, { QUIET_LIMIT } from '../public/js/game.js';
import { legalMoves, RED, WHITE, RED_KING, WHITE_KING } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { players, newGame, boardFrom, gameFrom, snapshot, pathOf } from './helpers.js';

const move = (text) => ({ type: 'move', path: pathOf(text) });

// シード付きの乱数で、指せる手から選んで最後まで（か上限まで）打つ
function playRandom(seed, limit = 600) {
    const random = createRandom(seed);
    const game = newGame([false, false]);
    while (!game.isOver() && game.ply < limit) {
        const moves = game.moves();
        expect(game.applyCommand(game.current, { type: 'move', path: moves[Math.floor(random() * moves.length)].path })).toBe(true);
    }
    return game;
}

describe('始まり', () => {
    it('2人で遊び、赤（席0）が先手', () => {
        expect(() => new Game([{ name: 'A' }])).toThrow();
        const game = newGame();
        expect(game.current).toBe(0);
        expect(game.actors()).toEqual([0]);
        expect(game.moves().length).toBe(7);
    });

    it('redSeat を指定すると、その席が赤（先手）になる', () => {
        const game = new Game(players([false, false]), { redSeat: 1 });
        expect(game.redSeat).toBe(1);
        expect(game.current).toBe(1);
        expect(game.actors()).toEqual([1]);
        expect(game.moves(1).length).toBe(7);
        // 白（席0）はまだ打てない
        expect(game.applyCommand(0, move('c3-d4'))).toBe(false);
        expect(game.applyCommand(1, move('c3-d4'))).toBe(true);
        expect(game.current).toBe(0);
    });

    it('redSeat は記録に残り、再現しても同じ席が赤になる', () => {
        const game = new Game(players([false, false]), { redSeat: 1 });
        expect(game.applyCommand(1, move('c3-d4'))).toBe(true);
        const saved = game.persist();
        const replayed = Game.replay(saved.players, saved.options, saved.commands);
        expect(replayed.redSeat).toBe(1);
        expect(replayed.board).toEqual(game.board);
        expect(replayed.current).toBe(game.current);
    });
});

describe('断る操作', () => {
    it('手番でない人・指せない手・おかしな操作は断り、状態を変えない', () => {
        const game = newGame();
        const before = snapshot(game);
        const bad = [
            [1, move('b6-a5')],            // 白は手番でない
            [0, move('c3-c4')],            // 斜めでない
            [0, move('c3-e5')],            // 2つ進む
            [0, move('a1-b2')],            // 自分の駒がある
            [0, move('d4-e5')],            // 駒がない
            [0, { type: 'move', path: [] }],
            [0, { type: 'move', path: [40] }],
            [0, { type: 'move', path: [40, 33.5] }],
            [0, { type: 'move', path: ['40', '33'] }],
            [0, { type: 'move' }],
            [0, { type: 'pass' }],
            [0, null],
            [0, 'move'],
            [2, move('c3-d4')]
        ];
        bad.forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('取れるときに、取らない手は断る', () => {
        // 赤 b6 は白 c7 を跳べる。別の駒 c5 を進める手は、指せない
        const game = gameFrom(boardFrom(['', '..w', '.r', '..r']));
        expect(legalMoves(game.board, RED).every(m => m.caps.length > 0)).toBe(true);
        const before = snapshot(game);
        expect(game.applyCommand(0, move('c5-d6'))).toBe(false);
        expect(game.lastError).toBe('その手は指せません');
        expect(snapshot(game)).toBe(before);
        expect(game.applyCommand(0, move('b6-d8'))).toBe(true);
    });

    it('連続ジャンプは、途中までの手では指せない', () => {
        const game = gameFrom(boardFrom(['', '....w', '', '..w', '.r']));
        expect(game.applyCommand(0, move('b4-d6'))).toBe(false);
        expect(game.applyCommand(0, move('b4-d6-f8'))).toBe(true);
    });

    it('ランダムな操作を大量に送っても、断った操作は状態を変えず、受け付けた操作だけで同じ試合を再現できる', () => {
        for (let seed = 1; seed <= 20; seed++) {
            const random = createRandom(seed);
            const game = newGame([false, false]);
            for (let i = 0; i < 300 && !game.isOver(); i++) {
                const before = snapshot(game);
                const seat = random() < 0.2 ? 1 - game.current : game.current;
                const moves = game.moves(seat);
                const command = random() < 0.4
                    ? { type: 'move', path: [Math.floor(random() * 64), Math.floor(random() * 64)] }
                    : { type: 'move', path: moves[Math.floor(random() * moves.length)].path };
                if (!game.applyCommand(seat, command)) expect(snapshot(game)).toBe(before);
            }
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const replayed = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(replayed)).toBe(snapshot(game));
        }
    });
});

describe('指す', () => {
    it('動かすと手番が移り、記録・ログ・出来事が残る', () => {
        const game = newGame([false, false]);
        expect(game.applyCommand(0, move('c3-d4'))).toBe(true);
        expect(game.current).toBe(1);
        expect(game.ply).toBe(1);
        expect(game.commands).toEqual([{ playerId: 0, command: { type: 'move', path: pathOf('c3-d4') } }]);
        expect(game.logs.at(-1)).toContain('c3→d4');
        expect(game.events.at(-1)).toMatchObject({ type: 'move', seat: 0, captured: [], promote: false });
    });

    it('取ると、取った駒が盤から消え、連続ジャンプは1つの操作になる', () => {
        const game = gameFrom(boardFrom(['', '....w', '', '..w', '.r', '', '', 'r']));
        expect(game.applyCommand(0, move('b4-d6-f8'))).toBe(true);
        expect(game.counts().white).toBe(0);
        expect(game.commands).toHaveLength(1);
        expect(game.events.find(e => e.type === 'move').captured).toHaveLength(2);
        expect(game.board[pathOf('f8')[0]]).toBe(RED_KING);
        expect(game.logs.some(line => line.includes('キングになる'))).toBe(true);
    });
});

describe('終わり', () => {
    it('相手の駒を全部取ったら勝ち', () => {
        const game = gameFrom(boardFrom(['', '', '', '..w', '.r']));
        expect(game.applyCommand(0, move('b4-d6'))).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.endReason).toBe('wiped');
        expect(game.applyCommand(1, move('a7-b6'))).toBe(false);
        expect(game.actors()).toEqual([]);
    });

    it('相手が動かせなくなったら勝ち（駒が残っていても）', () => {
        // 白 b8 は、a7・c7 を赤に塞がれ、c7 を跳ぶ向こう（d6）も埋まる
        const game = gameFrom(boardFrom(['.w', 'r.', '.r.r']));
        expect(game.applyCommand(0, move('b6-c7'))).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.endReason).toBe('blocked');
        expect(game.counts().white).toBe(1);
    });

    it('取る手もふつうの駒の手も 40手ずつ出ないと、引き分け。ふつうの駒を進めると数え直す', () => {
        const kings = Array(64).fill(0);
        kings[56] = RED_KING;
        kings[7] = WHITE_KING;
        const game = gameFrom(kings);
        game.quiet = QUIET_LIMIT - 1;
        expect(game.applyCommand(0, move('a1-b2'))).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(null);
        expect(game.endReason).toBe('quiet');

        const withMan = Array(64).fill(0);
        withMan[56] = RED_KING;
        withMan[7] = WHITE_KING;
        withMan[pathOf('c3')[0]] = 1;
        const counting = gameFrom(withMan);
        counting.quiet = QUIET_LIMIT - 1;
        expect(counting.applyCommand(0, move('c3-d4'))).toBe(true);
        expect(counting.isOver()).toBe(false);
        expect(counting.quiet).toBe(0);
    });

    it('同じ局面（手番も同じ）が3回出たら、引き分け', () => {
        const kings = Array(64).fill(0);
        kings[56] = RED_KING;
        kings[7] = WHITE_KING;
        const game = gameFrom(kings);
        const loop = [move('a1-b2'), move('h8-g7'), move('b2-a1'), move('g7-h8')];
        for (let round = 0; round < 2; round++) {
            loop.forEach((command, i) => {
                if (!game.isOver()) expect(game.applyCommand(i % 2, command)).toBe(true);
            });
        }
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(null);
        expect(game.endReason).toBe('repeat');
        expect(game.ply).toBe(8);
    });

    it('ランダムな試合は、上限まで合法手だけで進み、終わったら勝敗の理由が合っている', () => {
        for (let seed = 1; seed <= 12; seed++) {
            const game = playRandom(seed);
            expect(game.ply).toBeGreaterThan(10);
            if (!game.isOver()) continue;
            const { red, white } = game.counts();
            if (game.endReason === 'wiped') expect(game.winner === 0 ? white : red).toBe(0);
            if (game.endReason === 'blocked') expect(game.moves(1 - game.winner)).toEqual([]);
            if (game.winner === null) expect(['quiet', 'repeat']).toContain(game.endReason);
        }
    });

    it('白の席が先に勝つこともある（席は色と無関係に勝敗を持つ）', () => {
        const game = gameFrom(boardFrom(['', '', '.w', '..r']), { current: 0, redSeat: 1 });
        // 席0は白。白は下へ進み、赤の駒 c5 を跳ぶ（取る手しかない）
        const cmd = legalMoves(game.board, WHITE)[0];
        expect(game.applyCommand(0, { type: 'move', path: cmd.path })).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.endReason).toBe('wiped');
    });
});

describe('記録からの再現', () => {
    it('記録から同じ局面になる（盤・手番・ログ・勝敗）', () => {
        for (let seed = 1; seed <= 10; seed++) {
            const game = playRandom(seed, 200);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const replayed = Game.replay(saved.players, saved.options, saved.commands);
            expect(replayed.board).toEqual(game.board);
            expect(replayed.current).toBe(game.current);
            expect(replayed.logs).toEqual(game.logs);
            expect(replayed.winner).toBe(game.winner);
            expect(replayed.endReason).toBe(game.endReason);
            expect(snapshot(replayed)).toBe(snapshot(game));
        }
    });

    it('通らない記録は、例外で知らせる', () => {
        expect(() => Game.replay(players([false, false]), {}, [{ playerId: 0, command: { type: 'move', path: [0, 9] } }])).toThrow();
    });
});
