import { describe, it, expect } from 'vitest';
import Game, { MAX_WAITS } from '../public/js/game.js';
import { createGameView, RECENT_EVENTS } from '../public/js/game-view.js';
import { PAWN, KNIGHT, QUEEN } from '../public/js/rules.js';
import { players, make, move, pieceCount } from './helpers.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('番の順と駒の受け渡し', () => {
    it('A白→B白→B黒→A黒の順で回り、ほかの人の操作は断る', () => {
        const game = make();
        expect(game.applyCommand(1, { type: 'move', from: 'e2', to: 'e4' })).toBe(false);
        expect(move(game, 'e2e4')).toBe(true);
        expect(game.turn).toBe(1);
        move(game, 'd2d4');
        expect(game.turn).toBe(2);
        move(game, 'e7e5');
        expect(game.turn).toBe(3);
        move(game, 'd7d5');
        expect(game.turn).toBe(0);
    });

    it('取った駒は相棒の持ち駒になり、駒の総数は変わらない', () => {
        const game = make();
        for (const uci of ['e2e4', 'a2a3', 'a7a6', 'd7d5', 'e4d5']) expect(move(game, uci)).toBe(true);
        expect(game.boards[0].pocket[0][PAWN]).toBe(0);
        expect(game.boards[1].pocket[1][PAWN]).toBe(1); // Bの黒（相棒）へ
        expect(pieceCount(game)).toBe(64);
    });

    it('成った駒を取ると、ポーンになって渡る', () => {
        const game = make({ fens: ['1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1', START] });
        for (const uci of ['a7a8q', 'e2e4', 'e7e5', 'b8a8']) expect(move(game, uci)).toBe(true);
        expect(game.boards[1].pocket[0][PAWN]).toBe(1); // Bの白へ
        expect(game.boards[1].pocket[0][QUEEN]).toBe(0);
    });
});

describe('詰みと待ち', () => {
    // A面の黒が、離れたルークの王手を受けていて、盤の上の手はない
    const CORNER = '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1';

    it('合駒で守れる王手は詰みにせず、番を飛ばして待つ。待ちきれないと詰み', () => {
        const game = make({ fens: [CORNER, START] });
        move(game, 'a1a8');
        expect(game.isOver()).toBe(false);
        const quiet = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
        let i = 0;
        while (!game.isOver() && i < 40) {
            expect(game.turn === 1 || game.turn === 2).toBe(true);
            expect(move(game, quiet[i % 4])).toBe(true);
            i++;
        }
        expect(game.reason).toBe('mate');
        expect(game.winnerTeam).toBe(0);
        expect(game.events.filter(e => e.type === 'wait')).toHaveLength(MAX_WAITS);
    });

    it('待つ間に相棒が駒を渡せば、打って守れる', () => {
        const game = make({ fens: [CORNER, '4k3/8/8/1n6/8/2N5/8/4K3 w - - 0 1'] });
        move(game, 'a1a8');
        expect(game.turn).toBe(1);
        move(game, 'c3b5');   // Bの白がナイトを取る → Aの黒へ
        expect(game.boards[0].pocket[1][KNIGHT]).toBe(1);
        move(game, 'e8d8');
        expect(game.turn).toBe(3);
        expect(move(game, 'N@e8')).toBe(true);
        expect(game.isOver()).toBe(false);
    });

    it('合駒できない詰みは、指した時点で勝ち。離れた王手はまだ詰みではない', () => {
        const far = make({ fens: ['6k1/5ppp/8/8/8/8/8/1Q2K3 w - - 0 1', START] });
        move(far, 'b1b8');
        expect(far.isOver()).toBe(false);
        const smothered = make({ fens: ['6rk/6pp/8/6N1/8/8/8/4K3 w - - 0 1', START] });
        move(smothered, 'g5f7');
        expect(smothered.reason).toBe('mate');
        expect(smothered.winnerTeam).toBe(0);
    });

    it('上限の手数になったら、駒の点で決める', () => {
        const game = make({ maxMoves: 2, fens: ['4k3/8/8/8/8/8/8/QQ2K3 w - - 0 1', START] });
        move(game, 'a1a2');
        move(game, 'e2e4');
        expect(game.reason).toBe('points');
        expect(game.winnerTeam).toBe(0);
        expect(game.winners).toEqual([0, 2]);
    });
});

describe('記録からの再現', () => {
    it('保存から同じ局面になる。ビューにシードはなく、対戦の途中は直近の出来事だけ', () => {
        const game = make();
        for (const uci of ['e2e4', 'd2d4', 'e7e5', 'd7d5', 'e4d5']) move(game, uci);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(createGameView(again, 0)).toEqual(createGameView(game, 0));
        expect(JSON.stringify(createGameView(game, 0))).not.toContain('seed');
        expect(createGameView(game, 0, { since: 1 }).events.length).toBeLessThanOrEqual(RECENT_EVENTS);
        expect(players()).toHaveLength(4);
    });
});
