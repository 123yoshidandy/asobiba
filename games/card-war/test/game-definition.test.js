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
    const create = (settings = definition.settings.defaults(), cpu = true) => definition.create({
        players: [{ name: 'A' }, { name: 'B', isCPU: cpu }], settings, random: createRandom(5)
    });

    it('2人だけで、足りない席は CPU で埋められる', () => {
        expect([definition.minPlayers, definition.maxPlayers, definition.allowCpu]).toEqual([2, 2, true]);
    });

    it('設定：モードと CPU の強さ。知らない値は読み替える', () => {
        expect(definition.settings.defaults()).toEqual({ mode: 'basic', cpuLevel: 'normal' });
        expect(definition.settings.validate({ mode: 'strategy', cpuLevel: 'hard' }, definition.settings.defaults())).toEqual({ mode: 'strategy', cpuLevel: 'strong' });
        expect(definition.settings.validate({ mode: 'x' }, definition.settings.defaults())).toEqual({ mode: 'basic', cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ mode: 3 }, definition.settings.defaults())).toThrow();
        expect(create({ mode: 'strategy', cpuLevel: 'strong' }).mode).toBe('strategy');
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const ctx = ctxFor(game, 0, { type: 'play', index: 0, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', 'index']);
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create({ mode: 'strategy', cpuLevel: 'normal' });
        game.applyCommand(0, { type: 'play', index: 0 });
        const before = snapshot(game);
        [[0, { type: 'play', index: 0 }], [1, { type: 'play', index: 99 }], [1, { type: 'draw' }], [1, { type: 'proxy' }], [1, null], [1, 'play']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected, JSON.stringify(command)).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('相手が出した札も、手札の中身も、シードも送らない（開くまでは、出したことだけ）', () => {
        const game = create({ mode: 'strategy', cpuLevel: 'normal' }, false);
        game.applyCommand(1, { type: 'play', index: 2 });
        const view = definition.view(game, 0, {});
        const text = JSON.stringify(view);
        expect(view.ready).toEqual([false, true]);
        expect(view.chosen).toBe(null);
        // 席0のビューにある札は、自分の上の3枚と、持っている札の一覧だけ
        const mine = new Set(game.players[0].hand);
        game.players[1].hand.forEach(card => expect(view.owned.includes(card) || view.top.includes(card)).toBe(false));
        expect(view.owned.every(card => mine.has(card))).toBe(true);
        expect(text).not.toContain('seed');
        expect(definition.view(game, 1, {}).chosen).toBe(2);
        const spectator = definition.spectatorView(game, {});
        expect(spectator.top).toEqual([]);
        expect(spectator.owned).toEqual([]);
    });

    it('基本モードでは、手札の中身はどの席にも送らない', () => {
        const game = create();
        const view = definition.view(game, 0, {});
        expect(view.top).toEqual([]);
        expect(view.owned).toEqual([]);
    });

    it('人が出したら CPU が出し、全員 CPU なら最後まで進む', () => {
        const game = create();
        expect(definition.cpu.needsStep(game)).toBe(true);
        definition.cpu.step(game);
        expect(definition.cpu.needsStep(game)).toBe(false);
        let steps = 0;
        game.players.forEach(p => { p.isCPU = true; });
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 5000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
    });

    it('対戦中に部屋を出た人の席は CPU が続け、保存して読み直しても CPU のまま', () => {
        const game = create({ mode: 'strategy', cpuLevel: 'normal' }, false);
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
