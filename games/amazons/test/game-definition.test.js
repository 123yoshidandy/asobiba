import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { snapshot, sq } from './helpers.js';

const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = () => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings: {}, random: createRandom(5) });

    it('2人用で、操作を受け付け、記録から同じ状態を再現できる（余計な項目は記録しない）', () => {
        expect([definition.minPlayers, definition.maxPlayers]).toEqual([2, 2]);
        const game = create();
        const ctx = ctxFor(game, 0, { type: 'move', from: sq(9, 3), to: sq(6, 3), arrow: sq(3, 6), extra: 'x' });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands[0].command).toEqual({ type: 'move', from: sq(9, 3), to: sq(6, 3), arrow: sq(3, 6) });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [{ type: 'pass' }, { type: 'undo' }, null, 'move', { type: 'move', from: 100, to: 1, arrow: 2 }, { type: 'move', from: sq(9, 3), to: sq(9, 6), arrow: sq(8, 6) }, { type: 'move', from: sq(9, 3), to: sq(6, 3), arrow: sq(4, 4) }, { type: 'place', sq: 3 }, { type: 'swap' }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        const other = ctxFor(game, 1, { type: 'move', from: sq(0, 3), to: sq(3, 3), arrow: sq(4, 3) });
        definition.actions.command(other);
        expect(other.rejected).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('部屋の設定で、盤の大きさと CPU の強さを決める。知らない値は既定に直す', () => {
        const base = definition.settings.defaults();
        expect(base).toEqual({ size: '10', level: 'normal', clock: 'none' });
        expect(definition.settings.validate({ size: '8', level: 'easy' }, base)).toEqual({ size: '8', level: 'easy', clock: 'none' });
        expect(definition.settings.validate({ size: '9', level: 'x' }, { size: '8', level: 'strong' })).toEqual({ size: '10', level: 'normal', clock: 'none' });
        expect(definition.settings.validate({}, { size: '8', level: 'strong' })).toEqual({ size: '8', level: 'strong', clock: 'none' });
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B', isCPU: true }], settings: { size: '8', level: 'strong' } });
        expect(game.size).toBe(8);
        expect(game.players[1].cpuLevel).toBe('strong');
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).size).toBe(8);
    });

    it('先手（朱）の席は firstSeat で決まる', () => {
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings: {}, firstSeat: 1 });
        expect(game.current).toBe(1);
        expect(game.seatColor(1)).toBe(1);
    });

    it('ビューに乱数やシードは入らず、観戦者のビューは手番を持たない', () => {
        const game = create();
        const view = definition.view(game, 0);
        expect(JSON.stringify(view)).not.toMatch(/seed|rng/i);
        expect(definition.spectatorView(game).myTurn).toBe(false);
        expect(createGameView(game, 0).size).toBe(10);
    });

    it('対戦中に抜けた席は CPU が引き継ぎ、保存しても残る。切断は待つ', () => {
        const game = create();
        const gone = { ignore: () => { gone.ignored = true; }, game, ignored: false };
        definition.onPlayerGone(gone, { seat: 1, reason: 'disconnected' });
        expect(gone.ignored).toBe(true);
        definition.onPlayerGone({ game, ignore: () => {} }, { seat: 1, reason: 'left' });
        expect(game.players[1].isCPU).toBe(true);
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).players[1].isCPU).toBe(true);
        // CPU は1手打てる
        definition.actions.command(ctxFor(game, 0, { type: 'move', from: sq(9, 3), to: sq(6, 3), arrow: sq(3, 6) }));
        expect(definition.cpu.needsStep(game)).toBe(true);
        definition.cpu.step(game);
        expect(game.commands).toHaveLength(2);
    });
});
