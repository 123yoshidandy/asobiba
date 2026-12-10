import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { RED, WHITE, ARROW, legalMoves, hasMove } from '../public/js/rules.js';
import { newGame, gameWith, snapshot, sq, firstLegal, playRandom } from './helpers.js';

const move = (from, to, arrow) => ({ type: 'move', from, to, arrow });

describe('1手（動かす→矢を撃つ）', () => {
    it('女王を動かして、動いた先から矢を撃つ。次は相手の番', () => {
        const game = newGame([false, false]);
        // 朱の d1 の女王（9,3）を d4（6,3）へ動かし、g7（3,6）へ矢を撃つ
        expect(game.applyCommand(0, move(sq(9, 3), sq(6, 3), sq(3, 6)))).toBe(true);
        expect(game.board[sq(9, 3)]).toBe(0);
        expect(game.board[sq(6, 3)]).toBe(RED);
        expect(game.board[sq(3, 6)]).toBe(ARROW);
        expect(game.current).toBe(1);
        expect(game.ply).toBe(1);
        expect(game.lastMove).toMatchObject({ seat: 0, from: sq(9, 3), to: sq(6, 3), arrow: sq(3, 6), color: RED });
        expect(game.events.at(-1)).toMatchObject({ type: 'move', from: sq(9, 3), to: sq(6, 3), arrow: sq(3, 6) });
    });

    it('先手は朱。firstSeat を 1 にすると、席1が朱で先に打つ', () => {
        const game = newGame([false, false], { firstSeat: 1 });
        expect(game.current).toBe(1);
        expect(game.seatColor(1)).toBe(RED);
        expect(game.applyCommand(0, firstLegal(game))).toBe(false);
        expect(game.applyCommand(1, firstLegal(game))).toBe(true);
        expect(game.seatColor(0)).toBe(WHITE);
    });

    it('矢は、動く前のマスにも撃てる', () => {
        const game = newGame([false, false]);
        expect(game.applyCommand(0, move(sq(9, 3), sq(6, 3), sq(9, 3)))).toBe(true);
        expect(game.board[sq(9, 3)]).toBe(ARROW);
    });

    it('正しくない操作は断り、状態を変えない', () => {
        const game = newGame([false, false]);
        const before = snapshot(game);
        const bad = [
            move(sq(0, 3), sq(1, 3), sq(2, 3)),             // 相手の女王
            move(sq(9, 3), sq(9, 6), sq(8, 6)),             // 自分の女王の上へ
            move(sq(9, 3), sq(8, 4), sq(8, 4)),             // 動いた先に矢
            move(sq(9, 3), sq(0, 3), sq(1, 3)),             // 相手の女王の上へ
            move(sq(9, 3), sq(6, 3), sq(4, 4)),             // 矢が直線でない
            move(sq(9, 3), sq(6, 3), 100),
            { type: 'move', from: 'a', to: 1, arrow: 2 },
            { type: 'pass' },
            { type: 'move' },
            null,
            'move'
        ];
        bad.forEach(command => {
            expect(game.applyCommand(0, command), JSON.stringify(command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        // 相手の番には打てない
        expect(game.applyCommand(1, firstLegal(game))).toBe(false);
        expect(snapshot(game)).toBe(before);
    });
});

describe('盤の大きさ', () => {
    it('既定は 10×10。8×8（入門）も選べて、知らない大きさは 10×10', () => {
        expect(newGame([false, false]).size).toBe(10);
        const small = newGame([false, false], { size: 8 });
        expect(small.size).toBe(8);
        expect(small.board).toHaveLength(64);
        expect(newGame([false, false], { size: 7 }).size).toBe(10);
        expect(createGameView(small, 0).size).toBe(8);
    });
});

describe('勝ち負け', () => {
    // 白の女王は角に1つ。まわり3マスのうち、2つは矢。朱が最後の1つに矢を撃てば、白は動けない
    const trapSetup = () => gameWith(8, [sq(4, 0, 8)], [sq(0, 0, 8)], [sq(0, 1, 8), sq(1, 1, 8)]);

    it('相手の番に、動かせる女王がなくなったら、動かした側の勝ち', () => {
        const game = trapSetup();
        expect(game.applyCommand(0, move(sq(4, 0, 8), sq(3, 0, 8), sq(1, 0, 8)))).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.phase).toBe('end');
        expect(hasMove(game.board, 8, WHITE)).toBe(false);
        expect(game.events.at(-1)).toMatchObject({ type: 'end', winner: 0 });
        expect(game.logs.at(-1)).toMatch(/勝ち/);
        expect(game.actors()).toEqual([]);
    });

    it('相手がまだ動けるあいだは、続く', () => {
        const game = trapSetup();
        expect(game.applyCommand(0, move(sq(4, 0, 8), sq(3, 0, 8), sq(3, 3, 8)))).toBe(true);
        expect(game.isOver()).toBe(false);
        expect(game.current).toBe(1);
    });

    it('終わったあとは、何も受け付けない', () => {
        const game = trapSetup();
        game.applyCommand(0, move(sq(4, 0, 8), sq(3, 0, 8), sq(1, 0, 8)));
        expect(game.applyCommand(1, move(sq(0, 0, 8), sq(0, 1, 8), sq(0, 2, 8)))).toBe(false);
        expect(game.applyCommand(0, move(sq(3, 0, 8), sq(4, 0, 8), sq(5, 0, 8)))).toBe(false);
    });

    it('無作為に打ち続けると、引き分けなく、必ずどちらかが勝って終わる', () => {
        for (const size of [8, 10]) {
            const game = playRandom(newGame([false, false], { size }), 7, 400);
            expect(game.isOver()).toBe(true);
            expect([0, 1]).toContain(game.winner);
            expect(legalMoves(game.board, size, game.seatColor(1 - game.winner))).toEqual([]);
        }
    });
});

describe('記録からの再現', () => {
    it('操作の記録から同じゲームを再現できる', () => {
        const game = playRandom(newGame([false, false], { size: 8 }), 3, 25);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const replayed = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(replayed)).toBe(snapshot(game));
        expect(replayed.size).toBe(8);
    });

    it('通らない記録は、例外で知らせる', () => {
        expect(() => Game.replay([{ name: 'a' }, { name: 'b' }], {}, [{ playerId: 1, command: firstMoveOf() }])).toThrow();
    });
});

const firstMoveOf = () => ({ type: 'move', from: sq(9, 3), to: sq(6, 3), arrow: sq(3, 6) });

describe('ビュー', () => {
    it('隠す情報はなく、盤・手番・矢の数を返す', () => {
        const game = newGame([false, false]);
        game.applyCommand(0, firstMoveOf());
        const view = createGameView(game, 1);
        expect(view.you).toBe(1);
        expect(view.myTurn).toBe(true);
        expect(view.size).toBe(10);
        expect(view.arrows).toBe(1);
        expect(view.board[sq(3, 6)]).toBe(ARROW);
        expect(view.events.at(-1)).toMatchObject({ type: 'move', arrow: sq(3, 6) });
        expect(Object.keys(view)).not.toContain('seed');
        expect(createGameView(game, null).myTurn).toBe(false);
    });
});
