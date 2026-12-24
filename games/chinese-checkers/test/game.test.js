import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView, movesSince } from '../public/js/game-view.js';
import { CORNERS, CELLS, SEAT_CORNERS, holeAt } from '../public/js/rules.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { newGame, at, snapshot, setBoard } from './helpers.js';

const move = (game, path, seat = game.current) => game.applyCommand(seat, { type: 'move', path });

describe('始まり', () => {
    it('2・3・4・6人で始められる。ほかの人数（1・5・7）は断る', () => {
        [2, 3, 4, 6].forEach(n => {
            const game = new Game(Array.from({ length: n }, (_, i) => ({ name: `P${i}` })));
            expect(game.count).toBe(n);
            expect(game.board.filter(Boolean)).toHaveLength(10 * n);
            expect(game.current).toBe(0);
        });
        [1, 5, 7, 0].forEach(n => expect(() => new Game(Array.from({ length: n }, (_, i) => ({ name: `P${i}` })))).toThrow());
    });

    it('最初に動く席は firstSeat（範囲外は 0）。席順は変わらない', () => {
        expect(new Game([{}, {}, {}], { firstSeat: 2 }).current).toBe(2);
        expect(new Game([{}, {}, {}], { firstSeat: 9 }).current).toBe(0);
        expect(new Game([{}, {}], { firstSeat: 1 }).homeCorner(1)).toBe(3);
    });

    it('席ごとの陣とゴール（2人：上と下、4人：右上・右下・左下・左上）', () => {
        const g2 = newGame([false, false]);
        expect([g2.homeCorner(0), g2.goalCorner(0), g2.homeCorner(1), g2.goalCorner(1)]).toEqual([0, 3, 3, 0]);
        const g4 = new Game([{}, {}, {}, {}]);
        expect(SEAT_CORNERS[4]).toEqual([1, 2, 4, 5]);
        expect([0, 1, 2, 3].map(s => g4.goalCorner(s))).toEqual([4, 5, 1, 2]);
    });
});

describe('手番と操作', () => {
    it('番に動かすと、次の席へ（席の順に回る。6人でも）', () => {
        const game = new Game(Array.from({ length: 6 }, (_, i) => ({ name: `P${i}` })));
        const seats = [];
        for (let i = 0; i < 8; i++) {
            seats.push(game.current);
            const m = game.moves()[0];
            expect(move(game, m.path)).toBe(true);
        }
        expect(seats).toEqual([0, 1, 2, 3, 4, 5, 0, 1]);
        expect(game.ply).toBe(8);
    });

    it('断る操作は、状態を変えずに理由を返す：番でない・自分の駒でない・空きでない・飛べない・知らない操作・終わったあと', () => {
        const game = newGame([false, false]);
        const before = snapshot(game);
        const tip = CORNERS[0][0];
        const fail = (seat, command) => {
            expect(game.applyCommand(seat, command), JSON.stringify(command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        };
        fail(1, { type: 'move', path: [CORNERS[3][0], at(12, 12)] });                 // 番でない
        fail(0, { type: 'move', path: [CORNERS[3][0], at(12, 12)] });                 // 相手の駒
        fail(0, { type: 'move', path: [at(8, 12), at(8, 14)] });                      // 空きの穴から
        fail(0, { type: 'move', path: [tip, CORNERS[0][1]] });                        // 駒のある穴へ
        fail(0, { type: 'move', path: [CORNERS[0][3], at(5, 12)] });                  // 遠すぎる
        fail(0, { type: 'move', path: 'x' });
        fail(0, { type: 'move' });
        fail(0, { type: 'swap' });
        fail(0, null);
        fail(0, 'move');
        expect(snapshot(game)).toBe(before);
        expect(game.commands).toHaveLength(0);
    });

    it('記録には、余計な項目を入れない', () => {
        const game = newGame([false, false]);
        const m = game.moves()[0];
        expect(game.applyCommand(0, { type: 'move', path: m.path, extra: 1, seat: 5 })).toBe(true);
        expect(game.commands[0]).toEqual({ playerId: 0, command: { type: 'move', path: m.path } });
    });

    it('駒を動かすと、出発の穴は空き、着いた穴に駒が移る。飛び越した駒は残る。lastMove と trail が残る', () => {
        const game = newGame([false, false]);
        const jump = game.moves().find(x => x.jump);
        expect(move(game, jump.path)).toBe(true);
        expect(game.board[jump.from]).toBe(0);
        expect(game.board[jump.to]).toBe(1);
        // 飛び越した駒の数は変わらない（取らない）
        expect(game.board.filter(v => v === 1)).toHaveLength(10);
        expect(game.board.filter(v => v === 2)).toHaveLength(10);
        expect(game.lastMove).toEqual({ seat: 0, path: jump.path });
        expect(game.trail).toEqual([{ seat: 0, from: jump.from, to: jump.to }]);
    });
});

describe('勝ち', () => {
    it('最後の1個がゴールに入ると、その場で終わり、勝者はその席。ゴールの陣が光る', () => {
        const game = newGame([false, false]);
        // 赤（席0）：9個がすでにゴール（下の陣）に入り、残りの1個が、あと1歩
        const goal = CORNERS[3];
        const last = goal[0];                      // 下の陣の最初の穴 (13,9)
        const approach = holeAt(12, 8);            // その隣（左上）
        game.board.fill(0);
        goal.slice(1).forEach(i => { game.board[i] = 1; });
        game.board[approach] = 1;
        CORNERS[0].forEach(i => { game.board[i] = 2; });
        expect(move(game, [approach, last])).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.logs.at(-1)).toContain('勝ち');
        const view = createGameView(game, 1);
        expect(view.over).toBe(true);
        expect(view.winCells).toEqual([...goal]);
        // 終わったあとは動かせない
        expect(move(game, game.moves(1)[0]?.path ?? [0, 1], 1)).toBe(false);
        expect(game.applyCommand(0, { type: 'move', path: [0, 1] })).toBe(false);
    });

    it('相手の駒が1つ居座っても、ゴールの穴が全部ふさがり、自分の駒が9個入れば勝ち', () => {
        const game = newGame([false, false]);
        const goal = CORNERS[3];
        game.board.fill(0);
        goal.forEach((i, k) => { game.board[i] = k === 5 ? 2 : 1; });
        // 9個目が入る手：ゴールの外から1個
        game.board[goal[0]] = 0;
        game.board[holeAt(12, 8)] = 1;
        expect(move(game, [holeAt(12, 8), goal[0]])).toBe(true);
        expect(game.winner).toBe(0);
    });

    it('動かせる駒がない席は、番を飛ばす', () => {
        const game = new Game([{}, {}, {}]);
        // 席1の駒は上の先端の1個だけ。隣（1,11）（1,13）と、その向こう（2,10）（2,14）が席0の駒で埋まり、歩くことも飛ぶこともできない
        setBoard(game, { 0: [[1, 11], [1, 13], [2, 10], [2, 14], [8, 12]], 1: [[0, 12]], 2: [[12, 12]] });
        expect(game.moves(1)).toHaveLength(0);
        expect(move(game, [at(8, 12), at(8, 10)])).toBe(true);
        expect(game.current).toBe(2);
        expect(game.logs.some(l => l.includes('番を飛ばす'))).toBe(true);
        expect(game.events.some(e => e.type === 'pass' && e.seat === 1)).toBe(true);
    });
});

describe('居座りの勝ちの設定', () => {
    it('blockedWin は保存と再現に残る。設定のない対局には入らない', () => {
        const game = newGame([false, false], { blockedWin: true });
        expect(Game.replay(game.persist().players, game.persist().options, []).options.blockedWin).toBe(true);
        expect(newGame([false, false]).options.blockedWin).toBeUndefined();
    });
});

describe('ほかの席の手の印', () => {
    it('自分の直前の手より後の手だけを返す。まだ動いていなければすべて', () => {
        const trail = [{ seat: 0 }, { seat: 1 }, { seat: 0 }, { seat: 1 }, { seat: 2 }];
        expect(movesSince(trail, 0)).toEqual([{ seat: 1 }, { seat: 2 }]);
        expect(movesSince(trail, 2)).toEqual([]);
        expect(movesSince(trail, 3)).toEqual(trail);
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ状態になる。途中までの記録からも', () => {
        const players = [{ name: 'A', isCPU: true, cpuLevel: 'normal' }, { name: 'B', isCPU: true, cpuLevel: 'normal' }, { name: 'C', isCPU: true, cpuLevel: 'normal' }];
        const game = new Game(players, { startedAt: 5 });
        for (let i = 0; i < 40; i++) runCpuStep(game);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        const half = Game.replay(saved.players, saved.options, saved.commands.slice(0, 10));
        expect(half.ply).toBe(10);
        expect(half.current).toBe(10 % 3);
    });

    it('再現できない記録は例外になる', () => {
        const players = [{ name: 'A' }, { name: 'B' }];
        expect(() => Game.replay(players, {}, [{ playerId: 1, command: { type: 'move', path: [0, 1] } }])).toThrow();
    });

    it('乱数は使わない：同じ記録は何度再現しても同じ', () => {
        const random = createRandom(7);
        const game = newGame([false, false]);
        for (let i = 0; i < 20; i++) {
            const moves = game.moves();
            move(game, moves[Math.floor(random() * moves.length)].path);
        }
        const a = Game.replay(game.players, game.options, game.commands);
        const b = Game.replay(game.players, game.options, game.commands);
        expect(snapshot(a)).toBe(snapshot(b));
    });
});

describe('ビュー', () => {
    it('盤・各席の陣・ゴールの駒の数・番が分かる。ビューを書き換えても、ゲームは変わらない', () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }]);
        const view = createGameView(game, 1);
        expect(view.board).toEqual([...game.board]);
        expect(view.players.map(p => [p.home, p.goal, p.inGoal])).toEqual([[1, 4, 0], [2, 5, 0], [4, 1, 0], [5, 2, 0]]);
        expect(view.you).toBe(1);
        expect(view.orient).toBe(1);
        expect(view.myTurn).toBe(false);
        expect(createGameView(game, 0).myTurn).toBe(true);
        expect(createGameView(game, 0, { orient: 2 }).orient).toBe(2);
        expect(createGameView(game, null).myTurn).toBe(false);
        view.board[0] = 9;
        expect(game.board[0]).toBe(0);
        expect(game.board).toHaveLength(CELLS);
    });
});
