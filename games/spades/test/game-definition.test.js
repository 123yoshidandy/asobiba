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
    const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }, { name: 'D', isCPU: true }], random: createRandom(5), settings });

    it('席は4つで、足りない席は CPU で埋める', () => {
        expect(definition.minPlayers).toBe(4);
        expect(definition.maxPlayers).toBe(4);
        expect(definition.allowCpu).toBe(true);
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const ctx = ctxFor(game, 1, { type: 'bid', bid: 4, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', 'bid']);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [[1, { type: 'play', card: '2C' }], [0, { type: 'bid', bid: 3 }], [1, { type: 'bid', bid: 14 }], [1, { type: 'proxy' }], [1, null], [1, 'bid']].forEach(([seat, command]) => {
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

    it('設定：CPU の強さと目標の点。古い強さの名前や知らない値は読み替える', () => {
        const defaults = definition.settings.defaults();
        expect(defaults).toEqual({ level: 'normal', target: '500', style: 'pair' });
        expect(definition.settings.validate({ level: 'hard', target: 250 }, defaults)).toEqual({ level: 'strong', target: '250', style: 'pair' });
        expect(definition.settings.validate({ target: 'x' }, { level: 'easy', target: '250' })).toEqual({ level: 'easy', target: '500', style: 'pair' });
        expect(definition.settings.validate({}, { level: 'easy', target: '250' })).toEqual({ level: 'easy', target: '250', style: 'pair' });
        const game = create({ level: 'strong', target: '250' });
        expect(game.target).toBe(250);
        expect(game.level).toBe('strong');
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).level).toBe('strong');
        expect(definition.restore(definition.persist(create())).target).toBe(500);
    });

    it('人間が操作するまで CPU が進め、全員 CPU なら最後まで進む', () => {
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B', isCPU: true }, { name: 'C', isCPU: true }, { name: 'D', isCPU: true }], random: createRandom(5) });
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        expect(game.players.map(p => p.bid)).toEqual([null, 3, 3, 3].map((b, i) => (i === 0 ? null : game.players[i].bid)));
        expect(game.players[1].bid).not.toBe(null);
        expect(game.players[0].bid).toBe(null);
        expect(game.turn).toBe(0);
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
