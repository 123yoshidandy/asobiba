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
        const game = create();
        const ctx = ctxFor(game, 0, { type: 'guess', choice: 'high', extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', 'choice']);
        let steps = 0;
        while (definition.cpu.needsStep(game) && steps++ < 50) definition.cpu.step(game);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create(definition.settings.defaults(), 3, 3);
        const before = snapshot(game);
        [[1, { type: 'guess', choice: 'high' }], [0, { type: 'guess', choice: 'middle' }], [0, { type: 'draw' }], [0, { type: 'proxy' }], [0, null], [0, 'guess']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected, JSON.stringify(command)).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('山札の並びもシードも送らない（見せるのは、場の札と残りの枚数だけ）', () => {
        const game = create(definition.settings.defaults(), 2, 2);
        const view = definition.view(game, 0, {});
        const text = JSON.stringify(view);
        expect(text).not.toContain('seed');
        expect(text).not.toContain('"deck"');
        expect(view.field).toBe(game.field);
        expect(view.deckCount).toBe(game.deck.length);
        const spectator = definition.spectatorView(game, {});
        expect(spectator.you).toBe(null);
        expect(JSON.stringify(spectator)).not.toContain('"deck"');
    });

    it('番が回った CPU が打ち、全員 CPU なら最後まで進む', () => {
        const game = create(definition.settings.defaults(), 3, 1);
        // 席0 は人の番。外れるまで人が打つ（ハイ固定）と、CPU の番が来る
        let guard = 0;
        while (!definition.cpu.needsStep(game) && !game.isOver() && guard++ < 50) game.applyCommand(0, { type: 'guess', choice: 'high' });
        if (!game.isOver()) {
            expect(definition.cpu.needsStep(game)).toBe(true);
            const before = definition.cpu.progress(game);
            definition.cpu.step(game);
            expect(definition.cpu.progress(game)).toBeGreaterThan(before);
        }
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 5000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
    });

    it('対戦中に部屋を出た人の席は CPU が続け、保存して読み直しても CPU のまま', () => {
        const game = create(definition.settings.defaults(), 2, 2);
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        expect(definition.cpu.needsStep(game)).toBe(true);
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(restored.players[0].isCPU).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
    });
});
