import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { BLACK, WHITE, rotated } from '../public/js/rules.js';
import { newGame, gameWith, playMoves, snapshot, boardOf } from './helpers.js';

const move = (sq, quad = 0, dir = 'cw') => ({ type: 'move', sq, quad, dir });

describe('1手（置く→回す）', () => {
    it('置いて、指定した小盤を回す。次は相手の番', () => {
        const game = newGame([false, false]);
        expect(game.applyCommand(0, move(0, 0, 'cw'))).toBe(true);
        // (0,0) に置いた黒が、左上の小盤の時計回りで (0,2) へ動く
        expect(game.board[2]).toBe(BLACK);
        expect(game.board[0]).toBe(0);
        expect(game.current).toBe(1);
        expect(game.ply).toBe(1);
        expect(game.lastMove).toMatchObject({ seat: 0, sq: 0, quad: 0, dir: 'cw', color: BLACK });
    });

    it('別の小盤を回しても、置いた石は動かない', () => {
        const game = newGame([false, false]);
        game.applyCommand(0, move(0, 3, 'ccw'));
        expect(game.board[0]).toBe(BLACK);
    });

    it('先手は黒。firstSeat を 1 にすると、席1が黒で先に打つ', () => {
        const game = newGame([false, false], { firstSeat: 1 });
        expect(game.current).toBe(1);
        expect(game.seatColor(1)).toBe(BLACK);
        expect(game.applyCommand(0, move(0))).toBe(false);
        expect(game.applyCommand(1, move(0))).toBe(true);
        expect(game.board.includes(BLACK)).toBe(true);
        expect(game.seatColor(0)).toBe(WHITE);
    });

    it('置けない・回せない操作は断り、状態を変えない', () => {
        const game = newGame([false, false]);
        game.applyCommand(0, move(7, 1));
        const before = snapshot(game);
        const bad = [
            [0, move(7, 1)],                 // 石のあるマス（回したあとの位置でなく、置く前の盤で判定。7 は動いている）
            [1, move(36)], [1, move(-1)], [1, move(1.5)], [1, move('3')],
            [1, move(3, 4)], [1, move(3, -1)], [1, move(3, 0, 'up')], [1, { type: 'place', sq: 3 }], [1, { type: 'move', sq: 3 }],
            [1, null], [1, 'move'], [0, move(3)]   // 席0は今は相手の番
        ];
        bad.forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command), JSON.stringify(command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('回したあとに石の動いたマスにも置ける・動かして空いたマスは空き', () => {
        const game = newGame([false, false]);
        game.applyCommand(0, move(0, 0, 'cw'));      // 黒が (0,2)=2 へ
        expect(game.applyCommand(1, move(2, 0, 'cw'))).toBe(false);   // 2 は石がある
        expect(game.applyCommand(1, move(0, 3, 'cw'))).toBe(true);    // 0 は空いた
    });
});

describe('勝ち負けと引き分け', () => {
    it('回した結果、自分の5つ並びができたら勝ち（置いただけでは足りない）', () => {
        // 黒が1行目の 0・1・2 と、右上の小盤の 5・11 を持つ。右上を反時計回りに回すと、5・11 が 3・4 へ動いて5つ並ぶ
        const game = gameWith([0, 1, 2, 5, 11], [7, 13, 20, 26, 33]);
        game.ply = 10;
        // 先に別の1つを置いて、そのあと右上を回す（石を置くのは空きマス 15、白は動かない）
        expect(game.applyCommand(0, move(15, 1, 'ccw'))).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.draw).toBe(false);
        expect(game.winLines[0].color).toBe(BLACK);
        expect(game.winLines[0].cells).toEqual([0, 1, 2, 3, 4]);
    });

    it('置いて5つ並んでも、回して崩れたら続く', () => {
        const game = gameWith([0, 1, 2, 3], [7, 13, 20, 26]);
        // 4 に置くと 0〜4 が5つ並ぶが、左上の小盤を回すと崩れる
        expect(game.applyCommand(0, move(4, 0, 'cw'))).toBe(true);
        expect(game.isOver()).toBe(false);
        expect(game.current).toBe(1);
    });

    it('相手の5つ並びを作ってしまう手は、相手の勝ちとして終わる', () => {
        // 白は 0・1・2 と、右上の小盤の 5・11 を持つ。黒が右上を反時計回りに回すと、白の 5・11 が 3・4 へ動いて、白が5つ並ぶ
        const game = gameWith([20, 26], [0, 1, 2, 5, 11], { current: 0 });
        game.ply = 7;
        expect(game.applyCommand(0, move(15, 1, 'ccw'))).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(1);
        expect(game.logs.at(-1)).toContain('相手の回した小盤');
    });

    it('回した結果、両方に5つ並びができたら引き分け', () => {
        // 黒は 1 行目の 0・1・2 と右上の小盤の 5・11、白は 2 行目の 6・7・8 と右上の小盤の 4・10。
        // 右上を反時計回りに回すと、黒の 5・11 が 3・4 へ、白の 4 が 9 へ動き（10 は真ん中で動かない）、黒の1行目も白の2行目も5つ並ぶ
        const game = gameWith([0, 1, 2, 5, 11], [6, 7, 8, 4, 10], { current: 0 });
        expect(game.applyCommand(0, move(30, 1, 'ccw'))).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.draw).toBe(true);
        expect(game.winner).toBe(null);
        expect(game.winLines.map(l => l.color).sort()).toEqual([BLACK, WHITE]);
    });

    it('盤が埋まって、誰も並んでいなければ引き分け', () => {
        // 並びのできない模様で、35個を置いた局面から、最後の1個を置く
        const board = Array(36).fill(0);
        for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) board[r * 6 + c] = ((r >> 1) + c) % 2 === 0 ? BLACK : WHITE;
        board[35] = 0;
        const game = newGame([false, false]);
        game.board = board;
        game.ply = 35;
        game.current = game.seatOf(board.filter(Boolean).length % 2 === 0 ? BLACK : WHITE);
        const ok = game.applyCommand(game.current, move(35, 0, 'cw'));
        expect(ok).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.draw).toBe(true);
        expect(game.winner).toBe(null);
    });

    it('終わったあとは、何も受け付けない', () => {
        const game = gameWith([0, 1, 2, 5, 11], [7, 13, 20, 26, 33]);
        game.applyCommand(0, move(15, 1, 'ccw'));
        expect(game.applyCommand(1, move(16))).toBe(false);
        expect(game.moves()).toEqual([]);
        expect(game.actors()).toEqual([]);
    });
});

describe('記録からの再現', () => {
    it('操作の記録から同じゲームを再現できる', () => {
        const game = newGame([false, false]);
        playMoves(game, [{ sq: 0, quad: 1, dir: 'cw' }, { sq: 14, quad: 3, dir: 'ccw' }, { sq: 7, quad: 0, dir: 'cw' }, { sq: 20, quad: 2, dir: 'cw' }]);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const replayed = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(replayed)).toBe(snapshot(game));
    });

    it('通らない記録は、例外で知らせる', () => {
        expect(() => Game.replay([{ name: 'a' }, { name: 'b' }], {}, [{ playerId: 1, command: { type: 'move', sq: 0, quad: 0, dir: 'cw' } }])).toThrow();
    });
});

describe('ビュー', () => {
    it('隠す情報はなく、盤・手番・置けるマスを返す', () => {
        const game = newGame([false, false]);
        game.applyCommand(0, move(0, 0, 'cw'));
        const view = createGameView(game, 1);
        expect(view.you).toBe(1);
        expect(view.myTurn).toBe(true);
        expect(view.moves).toHaveLength(35);
        expect(view.board[2]).toBe(BLACK);
        expect(view.events.at(-1)).toMatchObject({ type: 'move', sq: 0, quad: 0, dir: 'cw' });
        expect(Object.keys(view)).not.toContain('seed');
        expect(createGameView(game, null).myTurn).toBe(false);
        // 回す前の盤は、イベントとビューの盤から求められる
        const before = rotated(view.board, 0, 'ccw');
        expect(before[0]).toBe(BLACK);
    });
});

describe('boardOf', () => {
    it('ヘルパーの確認', () => {
        expect(boardOf([1], [2])[1]).toBe(BLACK);
    });
});
