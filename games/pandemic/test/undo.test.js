import { describe, it, expect } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';
import { NEIGHBORS } from '../public/js/cities.js';
import { players } from './helpers.js';

const make = () => new LocalGameController({ players: players(2), options: { seed: 5, level: 'intro' }, mode: 'all' });
const drive = (c) => {
    const seat = c.game.current;
    return c.send(seat, { type: 'drive', pawn: seat, to: NEIGHBORS[c.game.players[seat].city][0] });
};

describe('1手戻す', () => {
    it('直前のアクションの前に戻る。山の並びは変わらない', () => {
        const c = make();
        expect(c.canUndo()).toBe(false);
        const before = c.getView();
        expect(drive(c)).toBe(true);
        expect(c.undo()).toBe(true);
        const after = c.getView();
        expect(after.players).toEqual(before.players);
        expect(after.actionsLeft).toBe(before.actionsLeft);
        expect(c.game.commands.length).toBe(0);
        c.stop();
    });

    it('札を引いたあとは戻せない', () => {
        const c = make();
        c.send(c.game.current, { type: 'pass' });
        expect(c.canUndo()).toBe(true);
        c.send(c.game.current, { type: 'draw' });
        expect(c.canUndo()).toBe(false);
        c.stop();
    });
});
