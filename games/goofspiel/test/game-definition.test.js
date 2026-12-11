import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { snapshot } from './helpers.js';

// netplay-kit が行う流れ（create → 操作 → persist → restore）を、共通部品なしでなぞる
const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = (settings = definition.settings.defaults(), count = 2, cpuFrom = 1) => definition.create({
        players: Array.from({ length: count }, (_, i) => ({ name: `P${i}`, isCPU: i >= cpuFrom })), settings, random: createRandom(5)
    });

    it('2〜4人で、足りない席は CPU で埋められる', () => {
        expect([definition.minPlayers, definition.maxPlayers, definition.allowCpu]).toEqual([2, 4, true]);
    });

    it('設定は CPU の強さだけ。知らない値や旧い id は読み替える', () => {
        expect(definition.settings.defaults()).toEqual({ cpuLevel: 'normal' });
        expect(definition.settings.validate({ cpuLevel: 'hard' }, definition.settings.defaults())).toEqual({ cpuLevel: 'strong' });
        expect(definition.settings.validate({ cpuLevel: 'x' }, definition.settings.defaults())).toEqual({ cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ cpuLevel: 3 }, definition.settings.defaults())).toThrow();
        expect(create({ cpuLevel: 'strong' }).options.cpuLevel).toBe('strong');
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create(definition.settings.defaults(), 2, 1);
        const ctx = ctxFor(game, 0, { type: 'bid', card: 7, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', 'card']);
        let steps = 0;
        while (definition.cpu.needsStep(game) && steps++ < 50) definition.cpu.step(game);
        expect(game.history).toHaveLength(1);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create(definition.settings.defaults(), 3, 3);
        game.applyCommand(0, { type: 'bid', card: 4 });
        const before = snapshot(game);
        [[0, { type: 'bid', card: 5 }], [1, { type: 'bid', card: 14 }], [1, { type: 'bid' }], [1, { type: 'guess', choice: 'high' }], [1, { type: 'proxy' }], [1, null], [1, 'bid']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected, JSON.stringify(command)).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('賞品の並び・シードも、ほかの人が伏せた札も送らない', () => {
        const game = create(definition.settings.defaults(), 3, 3);
        game.applyCommand(0, { type: 'bid', card: 11 });
        game.applyCommand(1, { type: 'bid', card: 12 });
        const view = definition.view(game, 2, {});
        const text = JSON.stringify(view);
        expect(text).not.toContain('seed');
        expect(text).not.toContain('"prizes"');
        expect(view.yourBid).toBe(null);
        expect(view.players.map(p => p.decided)).toEqual([true, true, false]);
        expect(definition.view(game, 0, {}).yourBid).toBe(11);
        const spectator = definition.spectatorView(game, {});
        expect(spectator.you).toBe(null);
        expect(spectator.yourBid).toBe(null);
    });

    it('まだ出していない CPU が1席ずつ出し、全員 CPU なら最後まで進む', () => {
        const game = create(definition.settings.defaults(), 3, 1);
        expect(definition.cpu.needsStep(game)).toBe(true);
        const before = definition.cpu.progress(game);
        definition.cpu.step(game);
        expect(definition.cpu.progress(game)).toBeGreaterThan(before);
        // 人の席 0 が出すまで、ラウンドは進まない
        let steps = 0;
        while (definition.cpu.needsStep(game) && steps++ < 50) definition.cpu.step(game);
        expect(game.round).toBe(0);
        expect(game.actors()).toEqual([0]);
        game.players.forEach(p => { p.isCPU = true; });
        steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 5000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
    });

    it('対戦中に部屋を出た人の席は CPU が続け、保存して読み直しても CPU のまま。伏せた札はそのまま', () => {
        const game = create(definition.settings.defaults(), 2, 2);
        game.applyCommand(0, { type: 'bid', card: 6 });
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        expect(game.players[0].bid).toBe(6);
        expect(definition.cpu.needsStep(game)).toBe(false);   // 席 0 はもう出している。席 1 は人
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 1, reason: 'left' });
        expect(definition.cpu.needsStep(game)).toBe(true);
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(restored.players[0].isCPU).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 0, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
    });
});
