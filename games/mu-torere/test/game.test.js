import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { ptOf, CENTER, initialBoard } from '../public/js/rules.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { newGame, setPosition, move, snapshot, players } from './helpers.js';

describe('はじめ', () => {
    it('白が先手。はじめの並びで、動かせる手は中央へ入る2手だけ', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.board).toEqual(initialBoard());
        expect(game.step()).toBe('move');
        expect(game.legal().moves).toHaveLength(2);
        expect(game.countsOf(0)).toEqual({ on: 4, total: 4 });
    });

    it('先手の席は firstSeat で決まる。白の席が先に動く', () => {
        const game = new Game(players([false, false]), { firstSeat: 1 });
        expect(game.current).toBe(1);
        expect(game.seatColor(1)).toBe(1);
        expect(move(game, 0, '5', '中')).toBe(false);
        expect(move(game, 1, '1', '中')).toBe(true);
        expect(game.current).toBe(0);
    });

    it('2人でなければ作れない', () => {
        expect(() => new Game(players([false]))).toThrow();
    });
});

describe('動かす', () => {
    it('隣に相手の駒がある駒が、中央へ入る。次は黒の番', () => {
        const game = newGame([false, false]);
        expect(move(game, 0, '4', '中')).toBe(true);
        expect(game.board[CENTER]).toBe(1);
        expect(game.board[ptOf('4')]).toBe(0);
        expect(game.current).toBe(1);
        expect(game.lastMove).toMatchObject({ seat: 0, from: ptOf('4'), to: CENTER });
        expect(game.logs.at(-1)).toContain('4→中');
    });

    it('通らない操作は断り、状態を変えない（相手の番・自分の駒でない・埋まっている・隣でない・中央に入れない・形が違う）', () => {
        const game = newGame([false, false]);
        const before = snapshot(game);
        expect(move(game, 1, '5', '中')).toBe(false);   // 相手の番
        expect(move(game, 0, '5', '中')).toBe(false);   // 相手の駒
        expect(move(game, 0, '1', '2')).toBe(false);    // 埋まっている
        expect(move(game, 0, '2', '中')).toBe(false);   // 両隣が味方で入れない
        expect(game.lastError).toBeTruthy();
        expect(move(game, 0, '1', '4')).toBe(false);    // 隣でない
        [null, 'move', { type: 'pass' }, { type: 'place', pt: 0 }, { type: 'move', from: 99, to: 1 }, { type: 'move', from: 'a', to: 1 }, { type: 'move', from: 0 }].forEach(command => {
            expect(game.applyCommand(0, command)).toBe(false);
        });
        expect(snapshot(game)).toBe(before);
    });

    it('中央の駒は、外周の空き点のどこへでも動かせる', () => {
        const game = setPosition(newGame([false, false]), { 中: 1, 1: 1, 2: 1, 3: 1, 5: 2, 6: 2, 7: 2, 8: 2 });
        expect(move(game, 0, '中', '4')).toBe(true);
        expect(game.board[ptOf('4')]).toBe(1);
    });
});

describe('勝ち・引き分け', () => {
    it('動かせなくなった側の負け', () => {
        // 白が 3 から 2 へ。黒は、どの駒も動かせなくなる
        const game = setPosition(newGame([false, false]), { 1: 1, 3: 1, 4: 1, 中: 1, 5: 2, 6: 2, 7: 2, 8: 2 });
        expect(move(game, 0, '3', '2')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.reason).toBe('blocked');
        expect(game.phase).toBe('end');
        expect(game.actors()).toEqual([]);
        expect(game.legal().moves).toEqual([]);
        expect(game.logs.at(-1)).toContain('勝ち');
        expect(move(game, 1, '5', '4')).toBe(false); // 終わったあとは打てない
    });

    it('同じ局面（手番も同じ）が3回出たら引き分け。1回目はゲーム開始の局面も数える', () => {
        const game = newGame([false, false]);
        // 6手で、はじめの並び（白の番）へ戻る。白 4→中、黒 5→4、白 中→5、黒 4→中、白 5→4、黒 中→5
        const cycle = [[0, '4', '中'], [1, '5', '4'], [0, '中', '5'], [1, '4', '中'], [0, '5', '4'], [1, '中', '5']].map(([seat, from, to]) => ({ seat, from, to }));
        let n = 0;
        while (!game.isOver() && n < 40) {
            const { seat, from, to } = cycle[n % 6];
            expect(move(game, seat, from, to), `${n}`).toBe(true);
            n++;
        }
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBeNull();
        expect(game.reason).toBe('repeat');
        // はじめの局面が 1 回、6 手ごとに 1 回ずつ増える。3 回目（12 手目）で引き分け
        expect(n).toBe(12);
    });
});

describe('記録・再現', () => {
    it('記録から同じゲームを再現できる。余計な項目は記録しない', () => {
        const game = newGame([false, false]);
        game.applyCommand(0, { type: 'move', from: ptOf('4'), to: CENTER, extra: 1 });
        expect(game.commands[0].command).toEqual({ type: 'move', from: ptOf('4'), to: CENTER });
        const { players: p, options, commands } = JSON.parse(JSON.stringify(game.persist()));
        expect(snapshot(Game.replay(p, options, commands))).toBe(snapshot(game));
        expect(() => Game.replay(p, options, [{ playerId: 0, command: { type: 'move', from: 0, to: 4 } }])).toThrow();
    });

    it('CPU 同士が最後まで打つと、必ず終わる（同じ局面3回の引き分けがあるので）', () => {
        ['easy', 'normal', 'strong'].forEach(level => {
            const game = new Game(players([true, true], level));
            for (let i = 0; i < 400 && !game.isOver(); i++) runCpuStep(game);
            expect(game.isOver(), level).toBe(true);
        });
    });
});

describe('ビュー', () => {
    it('盤・合法手・手番。隠す情報はない。ビューを書き換えても、ゲームは変わらない', () => {
        const game = newGame([false, false]);
        const view = createGameView(game, 0);
        expect(view.board).toEqual(game.board);
        expect(view.legal.moves).toHaveLength(2);
        expect(view.myTurn).toBe(true);
        expect(view.step).toBe('move');
        expect(createGameView(game, 1).myTurn).toBe(false);
        expect(createGameView(game, null).myTurn).toBe(false);
        view.board[0] = 0;
        expect(game.board[0]).toBe(1);
        expect(Object.keys(view).some(k => /seed|random|rng/i.test(k))).toBe(false);
    });

    it('終わったら、手番の人の合法手はなく、勝者と理由が入る', () => {
        const game = setPosition(newGame([false, false]), { 1: 1, 3: 1, 4: 1, 中: 1, 5: 2, 6: 2, 7: 2, 8: 2 });
        move(game, 0, '3', '2');
        const view = createGameView(game, 1);
        expect(view).toMatchObject({ over: true, winner: 0, reason: 'blocked', step: null, myTurn: false });
        expect(view.legal.moves).toEqual([]);
        expect(view.logs.length).toBeGreaterThan(0);
    });
});
