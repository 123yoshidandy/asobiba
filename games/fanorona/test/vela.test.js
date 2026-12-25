import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { captureSteps, VELA_LEFT, WHITE, CELLS } from '../public/js/rules.js';

const players = [{ name: 'A', isCPU: true, cpuLevel: 'easy' }, { name: 'B', isCPU: true, cpuLevel: 'easy' }];
const whiteCanCapture = (board) => Array.from({ length: CELLS }, (_, i) => i).some(i => board[i] === WHITE && captureSteps(board, i, WHITE).length);

describe('ヴェラ', () => {
    it('前半は、白は1個だけ取り、黒は取らずに、白が取れる形を残す', () => {
        const game = new Game(players, { vela: true });
        expect(game.moves().every(m => m.caps.length === 1)).toBe(true);
        const first = game.moves()[0];
        expect(game.applyCommand(0, { type: 'move', from: first.from, to: first.to, kind: first.kind })).toBe(true);
        expect(game.chain).toBe(null);
        expect(game.counts()[2]).toBe(21);
        expect(game.moves().every(m => m.kind === 'paika')).toBe(true);
        const reply = game.moves()[0];
        game.applyCommand(1, { type: 'move', from: reply.from, to: reply.to, kind: 'paika' });
        expect(whiteCanCapture(game.board)).toBe(true);
    });

    it('黒が5個になったら通常の決まりになり、CPU どうしで終局して、記録から再現できる', () => {
        const game = new Game(players, { vela: true });
        let steps = 0;
        while (!game.isOver() && steps++ < 4000) {
            const view = createGameView(game, game.current);
            if (view.velaActive) expect(view.pieces[1]).toBeGreaterThan(VELA_LEFT);
            expect(runCpuStep(game)).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        expect(Game.replay(game.persist().players, game.options, game.commands).board).toEqual(game.board);
    });

    it('オンラインの再戦は、前の敗者が白になる', () => {
        const room = [{ id: 'p1', name: 'A' }, { id: 'p2', name: 'B' }];
        const first = definition.create({ players: room, settings: {}, firstSeat: 0, carry: null });
        first.winner = 0;
        const carry = definition.carryOver(first, null);
        expect(carry).toEqual({ challenger: 'p2' });
        expect(definition.create({ players: room, settings: { vela: 'on' }, firstSeat: 0, carry }).whiteSeat).toBe(1);
    });

    it('部屋の設定がなければ、ふつうの決まり', () => {
        const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings, firstSeat: 0 });
        expect(create({}).options.vela).toBeUndefined();
        expect(create({ vela: 'on' }).options.vela).toBe(true);
        expect(createGameView(create({}), 0).vela).toBeUndefined();
        expect(definition.settings.validate({ vela: 'x' }, definition.settings.defaults()).vela).toBe('off');
    });
});
