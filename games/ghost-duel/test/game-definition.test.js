import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { snapshot } from './helpers.js';

const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};
const create = () => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings: { level: 'normal' }, random: createRandom(5) });

describe('オンライン対戦のゲームの定義', () => {
    it('操作を受け付け、記録から再現する。通らない操作は断る', () => {
        const game = create();
        const ok = ctxFor(game, 0, { type: 'setup', good: [0, 1, 2, 3], extra: 1 });
        definition.actions.command(ok);
        expect(ok.rejected).toBeNull();
        expect(game.commands[0].command).toEqual({ type: 'setup', good: [0, 1, 2, 3] });
        const before = snapshot(game);
        [null, { type: 'undo' }, { type: 'setup', good: [0, 1, 2, 3] }, { type: 'move', from: 25, to: 19 }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected, JSON.stringify(command)).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(before);
    });

    it('CPU の番を最後まで進められる', () => {
        const game = create();
        game.players.forEach(p => { p.isCPU = true; p.cpuLevel = 'normal'; });
        for (let steps = 0; !definition.isOver(game) && steps < 260; steps++) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
    });

    it('観戦者にも相手の席にも、正体とシードを送らない', () => {
        const game = create();
        definition.actions.command(ctxFor(game, 0, { type: 'setup', good: [0, 1, 2, 3] }));
        definition.actions.command(ctxFor(game, 1, { type: 'setup', good: [0, 1, 2, 3] }));
        for (const view of [definition.view(game, 1, {}), definition.spectatorView(game, {})]) {
            view.pieces.filter(p => p.seat === 0).forEach(p => expect(p.type).toBeNull());
            expect(JSON.stringify(view)).not.toContain('"seed"');
        }
    });
});
