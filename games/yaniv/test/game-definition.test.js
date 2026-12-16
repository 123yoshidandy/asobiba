import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { suggest } from '../public/js/cpu-player.js';
import { snapshot } from './helpers.js';

// netplay-kit が行う流れ（create → 操作 → persist → restore）を、共通部品なしでなぞる
const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = (settings = definition.settings.defaults()) => definition.create({
        players: [{ name: 'A' }, { name: 'B', isCPU: true }, { name: 'C', isCPU: true }], settings, random: createRandom(5)
    });

    it('設定の既定と検証：知らない値は断り、古い強さの名前は読み替える', () => {
        const defaults = definition.settings.defaults();
        expect(defaults).toEqual({ target: '100', level: 'normal' });
        expect(definition.settings.validate({ level: 'hard', extra: 1 }, defaults)).toEqual({ target: '100', level: 'strong' });
        expect(() => definition.settings.validate({ target: '70' }, defaults)).toThrow();
        expect(() => definition.settings.validate({ level: 3 }, defaults)).toThrow();
        const game = create({ ...defaults, target: '200', level: 'strong' });
        expect(game.options).toMatchObject({ target: 200, cpuLevel: 'strong' });
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        const seat = game.turn;
        const command = suggest(game, seat);
        expect(['discard', 'yaniv']).toContain(command.type);
        const ctx = ctxFor(game, seat, { ...command, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual(command);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        const restored = definition.restore(saved);
        expect(snapshot(restored)).toBe(snapshot(game));
        expect(restored.options.cpuLevel).toBe('normal');
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        const before = snapshot(game);
        const other = (game.turn + 1) % game.players.length;
        [[other, { type: 'yaniv' }], [game.turn, { type: 'discard', cards: ['ZZ'] }], [game.turn, { type: 'discard', cards: 'AS' }], [game.turn, { type: 'draw', from: 'stock' }], [game.turn, { type: 'knock', card: 'XX' }], [0, { type: 'proxy' }], [0, null], [1, 'draw']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ほかの人の手札・山札の中身・シードは送らない', () => {
        const game = create();
        const view = definition.view(game, 0, {});
        expect(view.hand).toEqual(game.players[0].hand);
        expect(JSON.stringify(view.events).includes('"hands"')).toBe(false);
        const spectator = definition.spectatorView(game, {});
        expect(spectator.hand).toEqual([]);
        expect(JSON.stringify(view)).not.toContain('"stock"');
        expect(JSON.stringify(view)).not.toMatch(/seed/i);
    });

    it('人間の番まで CPU が進め、全員 CPU なら最後まで進む', () => {
        const game = create();
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        expect(game.players[game.actors()[0]].isCPU).toBe(false);
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 20000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.result(game)).toEqual({ winners: game.winners });
    });

    it('対戦中に部屋を出た人の席は CPU が続ける', () => {
        const game = create();
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
    });
});
