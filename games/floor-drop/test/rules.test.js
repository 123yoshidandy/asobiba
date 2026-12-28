import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createState, applyTo, legalCommands, searchCommands } from '../public/js/rules.js';

describe('アイソレーションの決まり', () => {
    it('1歩動いてから、床を1マス落とすと相手の番になる', () => {
        let s = createState();
        expect([s.w, s.h]).toEqual([6, 8]);
        const from = s.pawns[0];
        s = applyTo(s, legalCommands(s)[0]);
        expect([s.turn, s.phase]).toEqual([1, 'drop']);
        expect(legalCommands(s).some(c => c.pt === from)).toBe(true);
        expect(legalCommands(s).some(c => s.pawns.includes(c.pt))).toBe(false);
        s = applyTo(s, { type: 'drop', pt: from });
        expect([s.turn, s.phase, s.cells[from]]).toEqual([2, 'move', 0]);
    });

    it('相手を囲んだら勝ち', () => {
        const s = { ...createState('short'), phase: 'drop' };
        s.pawns = [20, 0];
        s.cells[1] = 0;
        s.cells[5] = 0;
        expect(searchCommands(s).some(c => c.pt === 6)).toBe(true);
        const next = applyTo(s, { type: 'drop', pt: 6 });
        expect([next.winner, next.reason]).toEqual([1, 'trapped']);
    });

    it('遠くへの移動は断る', () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }]);
        expect(game.applyCommand(0, { type: 'move', to: 0 })).toBe(false);
    });
});
