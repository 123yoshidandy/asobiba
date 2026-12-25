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
    const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }], settings, random: createRandom(5) });

    it('2〜4人で、設定（目標・CPU の強さ）は読み替えて保つ', () => {
        expect([definition.minPlayers, definition.maxPlayers]).toEqual([2, 4]);
        expect(definition.settings.defaults()).toEqual({ target: '100', cpuLevel: 'normal' });
        expect(definition.settings.validate({ target: 50, cpuLevel: 'hard' }, definition.settings.defaults())).toEqual({ target: '50', cpuLevel: 'strong' });
        expect(definition.settings.validate({ target: 7, cpuLevel: 'x' }, definition.settings.defaults())).toEqual({ target: '100', cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ target: {} }, definition.settings.defaults())).toThrow();
        const game = create({ target: '50', cpuLevel: 'strong' });
        expect(game.target).toBe(50);
        expect(game.options.cpuLevel).toBe('strong');
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const ctx = ctxFor(game, 0, { type: 'play', card: game.players[0].hand[0], extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', 'card']);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [[1, { type: 'play', card: game.players[1].hand[0] }], [0, { type: 'draw' }], [0, { type: 'play', card: 'ZZ' }], [0, { type: 'proxy' }], [0, null], [1, 'draw']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ほかの人の手札は送らない', () => {
        const game = create();
        const text = JSON.stringify(definition.view(game, 0, {}));
        game.players[1].hand.forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(definition.spectatorView(game, {}).hand).toEqual([]);
    });

    it('人間の番まで CPU が進め、全員 CPU なら最後まで進む', () => {
        const game = create({ target: '50' });
        game.turn = 2;
        game.leader = 2;
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        expect(game.actors()).toEqual([0]);
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 20000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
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
