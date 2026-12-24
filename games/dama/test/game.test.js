import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { QUIET_LIMIT } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { newGame, gameWith, boardOf, sq, pathOf, snapshot, move, OLD_RECORD } from './helpers.js';

describe('進行', () => {
    it('黒の席が先に動かす。始めは取りがなく、前へ動く8つの手だけ', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.isOver()).toBe(false);
        expect(game.moves()).toHaveLength(8);
        expect(game.pieces()).toEqual([16, 16]);
        const black = game.moves()[0];
        expect(game.applyCommand(0, { type: 'move', path: black.path })).toBe(true);
        expect(game.current).toBe(1);
        expect(game.ply).toBe(1);
        expect(game.board[black.to]).toBe(1);
    });

    it('firstSeat を1にすると、席1が黒で先に動かす', () => {
        const game = newGame([false, false], { firstSeat: 1 });
        expect(game.current).toBe(1);
        expect(game.seatSide(1)).toBe(1);
        expect(game.seatSide(0)).toBe(2);
    });

    it('通らない操作は断り、状態を変えない', () => {
        const game = newGame([false, false]);
        const before = snapshot(game);
        const bad = [{ type: 'move', path: pathOf([6, 0], [5, 0]) }, { type: 'move', path: pathOf([5, 0], [4, 0], [4, 0]) }, { type: 'move', path: [99, 1] },
            { type: 'move', path: ['41', '33'] }, { type: 'move', path: [41] }, { type: 'move', path: 41 }, { type: 'move', from: 41, to: 33 },
            { type: 'move', path: Array(30).fill(1) }, { type: 'move', path: pathOf([5, 0], [4, 1]) },
            { type: 'remove', sq: 3 }, { type: 'pass' }, null, 'move'];
        bad.forEach(c => expect(game.applyCommand(0, c), JSON.stringify(c)).toBe(false));
        // 相手の駒は動かせない・相手の番
        expect(game.applyCommand(0, { type: 'move', path: pathOf([2, 2], [3, 2]) })).toBe(false);
        expect(game.applyCommand(1, { type: 'move', path: pathOf([5, 2], [4, 2]) })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('取れるときに取らない手は断る（理由を伝える）', () => {
        const game = gameWith(boardOf([[4, 3], [5, 6]], [[3, 3], [0, 0]]));
        expect(game.applyCommand(0, { type: 'move', path: pathOf([5, 6], [4, 6]) })).toBe(false);
        expect(game.lastError).toContain('取れるとき');
        expect(game.applyCommand(0, { type: 'move', path: pathOf([4, 3], [2, 3]) })).toBe(true);
        expect(game.captured).toEqual([1, 0]);
        expect(game.lastMove.captured).toEqual([sq([3, 3])]);
    });

    it('少なく取る手は断る（最多で取る）。最多の手は通る', () => {
        const game = gameWith(boardOf([[5, 1], [5, 5]], [[4, 1], [4, 5], [3, 6], [0, 0]]));
        expect(game.applyCommand(0, { type: 'move', path: pathOf([5, 1], [3, 1]) })).toBe(false);
        move(game, ...pathOf([5, 5], [3, 5], [3, 7]));
        expect(game.captured).toEqual([2, 0]);
    });

    it('連続ジャンプは途中で止められず、全体で1手になる', () => {
        const game = gameWith(boardOf([[5, 1]], [[4, 1], [3, 2], [2, 3], [0, 0]]));
        expect(game.applyCommand(0, { type: 'move', path: pathOf([5, 1], [3, 1]) })).toBe(false);
        move(game, ...pathOf([5, 1], [3, 1], [3, 3], [1, 3]));
        expect(game.captured).toEqual([3, 0]);
        expect(game.pieces()).toEqual([1, 1]);
        expect(game.ply).toBe(1);
        expect(game.current).toBe(1);
        expect(game.logs.at(-1)).toContain('3個取る');
        expect(game.events.at(-1)).toMatchObject({ type: 'move', from: sq([5, 1]), to: sq([1, 3]) });
    });

    it('最奥の段に着くと王に成る（手が終わったとき）。王の手は後ろへも動ける', () => {
        const game = gameWith(boardOf([[1, 3]], [[6, 6]]));
        move(game, ...pathOf([1, 3], [0, 3]));
        expect(game.board[sq([0, 3])]).toBe(3);
        expect(game.lastMove.promote).toBe(true);
        expect(game.logs.at(-1)).toContain('王に成る');
        move(game, ...pathOf([6, 6], [7, 6]));
        expect(game.board[sq([7, 6])]).toBe(4);
        move(game, ...pathOf([0, 3], [5, 3]));
        expect(game.board[sq([5, 3])]).toBe(3);
        expect(game.pieces()).toEqual([1, 1]);
    });
});

describe('勝ち・引き分け', () => {
    it('相手の駒を全部取ると勝ち', () => {
        const game = gameWith(boardOf([[4, 3]], [[3, 3]]));
        move(game, ...pathOf([4, 3], [2, 3]));
        expect(game.isOver()).toBe(true);
        expect([game.winner, game.winReason, game.isDraw()]).toEqual([0, 'stuck', false]);
        expect(game.applyCommand(1, { type: 'move', path: [0, 1] })).toBe(false);
        expect(game.moves()).toEqual([]);
        expect(game.actors()).toEqual([]);
    });

    it('相手に動ける手がなければ勝ち（駒が残っていても）', () => {
        // 白 (6,0) は、前（下）の (7,0)・右の (6,1) がふさがれ、飛ぶ先もない（黒 (5,0) が、黒に取られるのを防いでいる）。黒 (4,4) が1つ動いても、白は動けない
        const game = gameWith(boardOf([[7, 0], [6, 1], [6, 2], [5, 0], [4, 4]], [[6, 0]]));
        move(game, ...pathOf([4, 4], [4, 3]));
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.pieces()).toEqual([5, 1]);
    });

    it('白が勝つこともある（白の前は下。白が黒の駒を全部取る）', () => {
        const game = gameWith(boardOf([[3, 2]], [[2, 2]]), { current: 1 });
        move(game, ...pathOf([2, 2], [4, 2]));
        expect(game.isOver()).toBe(true);
        expect([game.winner, game.winReason]).toEqual([1, 'stuck']);
    });

    it('同じ局面が3回現れたら引き分け（王の往復）', () => {
        const game = gameWith(boardOf([], [], [[4, 4]], [[0, 0]]));
        const dance = [pathOf([4, 4], [4, 3]), pathOf([0, 0], [0, 1]), pathOf([4, 3], [4, 4]), pathOf([0, 1], [0, 0])];
        for (let lap = 0; lap < 2; lap++) {
            dance.forEach((path, i) => {
                if (game.isOver()) return;
                move(game, ...path);
                if (lap === 1 && i === 3) expect(game.isOver()).toBe(true);
            });
        }
        expect(game.isOver()).toBe(true);
        expect([game.winner, game.winReason, game.isDraw()]).toEqual([null, 'repeat', true]);
        expect(game.ply).toBe(8);
        expect(createGameView(game, 0).draw).toBe(true);
    });

    it('取りも駒の前進もない手が40手続いたら引き分け。取りか駒の前進があれば数えなおす（横の動きは数えなおさない）', () => {
        const game = gameWith(boardOf([], [], [[4, 4]], [[0, 0]]));
        game.quiet = QUIET_LIMIT - 2;
        move(game, ...pathOf([4, 4], [4, 3]));
        expect(game.isOver()).toBe(false);
        move(game, ...pathOf([0, 0], [0, 1]));
        expect(game.isOver()).toBe(true);
        expect([game.winner, game.winReason]).toEqual([null, 'quiet']);
        const g2 = gameWith(boardOf([[4, 3]], [[3, 3], [0, 0]]));
        g2.quiet = QUIET_LIMIT - 2;
        move(g2, ...pathOf([4, 3], [2, 3]));
        expect(g2.quiet).toBe(0);
        const g3 = gameWith(boardOf([[4, 3]], [[0, 0]], [], []));
        g3.quiet = 10;
        move(g3, ...pathOf([4, 3], [4, 4]));
        expect(g3.quiet).toBe(11);
        move(g3, ...pathOf([0, 0], [1, 0]));
        expect(g3.quiet).toBe(0);
    });

    it('取りや駒の前進があると、前の局面には戻れないので、局面の数えなおしになる', () => {
        const game = gameWith(boardOf([[4, 3]], [[3, 3], [0, 0]]));
        move(game, ...pathOf([4, 3], [2, 3]));
        expect(game.seen.size).toBe(1);
    });
});

describe('記録からの再現', () => {
    const randomGame = (seed, firstSeat = 0) => {
        const game = newGame([false, false], { firstSeat });
        const random = createRandom(seed);
        for (let i = 0; i < 1000 && !game.isOver(); i++) {
            const moves = game.moves();
            const m = moves[Math.floor(random() * moves.length)];
            if (!game.applyCommand(game.current, { type: 'move', path: m.path })) throw new Error('指せない手');
        }
        return game;
    };

    it('ランダムに指しても必ず終わり、勝ち・引き分けの理由が付く', () => {
        const reasons = new Set();
        for (let seed = 1; seed <= 12; seed++) {
            const game = randomGame(seed, seed % 2);
            expect(game.isOver(), `seed ${seed}`).toBe(true);
            reasons.add(game.winReason);
            expect(['stuck', 'repeat', 'quiet']).toContain(game.winReason);
            expect(game.winner === null).toBe(game.winReason !== 'stuck');
        }
        expect(reasons.has('stuck')).toBe(true);
    });

    it('persist した記録から再現すると、同じ状態になる', () => {
        for (const seed of [3, 5, 8]) {
            const game = randomGame(seed, seed % 2);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(again)).toBe(snapshot(game));
        }
    });

    it('途中までの記録から再現して続きを指せる（局面の数えなおしも同じ）', () => {
        const game = randomGame(4);
        const half = game.commands.slice(0, 20);
        const partial = Game.replay(game.persist().players, game.options, half);
        expect(partial.ply).toBe(20);
        expect(partial.seen.size).toBeGreaterThan(0);
    });

    it('前の版の記録も同じ局面に再生でき、続きを指せる。新しく指す手は、今の決まりで判定する', () => {
        const { players } = newGame([false, false]).persist();
        const before = Game.replay(players, {}, OLD_RECORD.slice(0, -1));
        const { playerId, command } = OLD_RECORD.at(-1);
        expect(before.applyCommand(playerId, command)).toBe(false);
        expect(before.lastError).toContain('いちばん多く');
        const game = Game.replay(players, {}, OLD_RECORD);
        expect(game.ply).toBe(OLD_RECORD.length);
        expect(game.lastMove.captured).toHaveLength(3);
        expect(game.board[command.path.at(-1)]).toBe(4);
        expect(game.applyCommand(game.current, { type: 'move', path: game.moves()[0].path })).toBe(true);
        expect(snapshot(Game.replay(players, {}, game.persist().commands))).toBe(snapshot(game));
    });

    it('再現できない記録は例外になる', () => {
        expect(() => Game.replay(newGame([false, false]).persist().players, {}, [{ playerId: 0, command: { type: 'move', path: [0, 1] } }])).toThrow();
    });
});

describe('ビュー', () => {
    it('盤・駒の数・指せる手・自分の番・直前の手・同じ局面の数が入る', () => {
        const game = newGame([false, false]);
        const view = createGameView(game, 0);
        expect(view.board).toEqual(game.board);
        expect(view.pieces).toEqual([16, 16]);
        expect(view.moves).toHaveLength(8);
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 1).myTurn).toBe(false);
        expect(createGameView(game, null).myTurn).toBe(false);
        expect(view.draw).toBe(false);
        expect(Object.values(view.seen)).toEqual([1]);
        view.board[3] = 5;
        expect(game.board[3]).not.toBe(5);
        move(game, ...view.moves[0].path);
        expect(createGameView(game, 0).lastMove.path).toEqual(view.moves[0].path);
        expect(createGameView(game, 1, { since: 1 }).logs).toEqual([]);
    });
});
