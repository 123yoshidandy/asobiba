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
    const create = (settings = definition.settings.defaults()) => definition.create({
        players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }], settings, random: createRandom(5)
    });

    it('設定：CPU の強さだけ。知らない値は読み替える', () => {
        expect(definition.settings.defaults()).toEqual({ cpuLevel: 'normal' });
        expect(definition.settings.validate({ cpuLevel: 'hard' }, definition.settings.defaults())).toEqual({ cpuLevel: 'strong' });
        expect(definition.settings.validate({ cpuLevel: 'x' }, definition.settings.defaults())).toEqual({ cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ cpuLevel: 3 }, definition.settings.defaults())).toThrow();
        expect(create({ cpuLevel: 'strong' }).options.cpuLevel).toBe('strong');
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const ctx = ctxFor(game, 0, { type: 'flip', slot: game.slots()[3], extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', 'slot']);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [[1, { type: 'flip', slot: 0 }], [0, { type: 'flip', slot: 99 }], [0, { type: 'play', card: 'AS' }], [0, { type: 'proxy' }], [0, null], [1, 'flip']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('輪の札の中身（めくる前）と、シードは送らない。めくった札は送る', () => {
        const game = create();
        const slot = game.slots()[0];
        const flipped = game.ring[slot];
        definition.actions.command(ctxFor(game, 0, { type: 'flip', slot }));
        const text = JSON.stringify(definition.view(game, 1, {}));
        game.ring.filter(c => c !== null).forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(text.includes(`"${flipped}"`)).toBe(true);
        expect(text).not.toContain('seed');
        expect(definition.spectatorView(game, {}).you).toBe(null);
    });

    it('人の番まで CPU が進め、全員 CPU なら最後まで進む', () => {
        const game = create();
        // 席0・席1は人。席0が打つと、席1（人）で止まる。CPU の席2は、席1のあとに動く
        definition.actions.command(ctxFor(game, 0, { type: 'flip', slot: game.slots()[0] }));
        expect(definition.cpu.needsStep(game)).toBe(false);
        definition.actions.command(ctxFor(game, 1, { type: 'flip', slot: game.slots()[0] }));
        expect(definition.cpu.needsStep(game)).toBe(true);
        let steps = 0;
        const before = definition.cpu.progress(game);
        definition.cpu.step(game);
        expect(definition.cpu.progress(game)).toBeGreaterThan(before);
        // 人2人を CPU に引き継いだら、最後まで進む
        game.players.forEach(p => { p.isCPU = true; });
        while (definition.cpu.needsStep(game) && steps++ < 3000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
    });

    it('対戦中に部屋を出た人の席は CPU が引き継ぐ。切断は待つ', () => {
        const game = create();
        const ctx = { game, ignore: () => { ctx.ignored = true; } };
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
        expect(game.players[1].isCPU).toBe(false);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'left' });
        expect(game.players[1].isCPU).toBe(true);
    });
});

describe('最初に動く席', () => {
    it('create に渡された firstSeat の席から始まり、保存から戻しても変わらない', () => {
        const players = [{ name: 'A' }, { name: 'B' }];
        const game = definition.create({ players, settings: definition.settings?.defaults?.() ?? {}, firstSeat: 1, random: () => 0.5, now: 0 });
        expect(game.actors()).toEqual([1]);
        const restored = definition.restore(structuredClone(definition.persist(game)));
        expect(restored.actors()).toEqual([1]);
        expect(restored.players.map(p => p.name)).toEqual(['A', 'B']);
    });
});

describe('送る出来事', () => {
    it('since がないときは全部、対戦の途中は新しい16件だけを送る', () => {
        const players = Array.from({ length: 4 }, (_, i) => ({ name: `p${i}`, isCPU: true }));
        let value = 7;
        const random = () => (value = value * 16807 % 2147483647) / 2147483647;
        const game = definition.create({ players, settings: definition.settings.defaults(), random, now: 0 });
        for (let i = 0; i < 1000 && game.events.length < 30; i++) definition.cpu.step(game, { random, now: i });
        const all = definition.view(game, 0, { since: null }).events;
        expect(all.length).toBeGreaterThanOrEqual(30);
        expect(definition.view(game, 0, { since: game.logTotal }).events).toEqual(all.slice(-16));
        expect(definition.spectatorView(game, { since: game.logTotal }).events).toHaveLength(16);
    });
});
