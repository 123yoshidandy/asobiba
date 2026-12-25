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
        players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }], settings, random: createRandom(5)
    });

    it('設定の既定と検証：知らない値は断り、古い強さの名前は読み替える', () => {
        const defaults = definition.settings.defaults();
        expect(defaults).toEqual({ rounds: '3', level: 'normal', laizi: 'off' });
        expect(definition.settings.validate({ level: 'hard', extra: 1 }, defaults)).toEqual({ rounds: '3', level: 'strong', laizi: 'off' });
        expect(() => definition.settings.validate({ rounds: '9' }, defaults)).toThrow();
        const game = create({ rounds: '5', level: 'strong' });
        expect(game.options).toMatchObject({ rounds: 5, cpuLevel: 'strong' });
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        const seat = game.actors()[0];
        const command = suggest(game, seat);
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
        const other = (game.actors()[0] + 1) % 3;
        for (const [seat, command] of [[other, { type: 'bid', points: 1 }], [game.actors()[0], { type: 'bid', points: 9 }], [game.actors()[0], { type: 'nope' }], [game.actors()[0], null]]) {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTypeOf('string');
        }
        expect(snapshot(game)).toBe(before);
    });

    it('ビューは、自分の手札だけ。観戦者には手札を送らない', () => {
        const game = create();
        const view = definition.view(game, 1);
        expect(view.hand).toEqual(game.players[1].hand);
        expect(view.players.every(p => !('hand' in p))).toBe(true);
        expect(definition.spectatorView(game).hand).toEqual([]);
        expect(JSON.stringify(view)).not.toContain(game.players[0].hand.join('","'));
        const deal = view.events.find(e => e.type === 'deal');
        expect(deal.hand).toEqual(game.players[1].hand);
        expect(deal.hands).toBeUndefined();
    });

    it('対戦中に部屋を出た人の席は CPU が引き継ぐ。切断は待つ', () => {
        const game = create();
        const ctx = { game, ignore: () => { ctx.ignored = true; }, ignored: false };
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
        expect(game.players[1].isCPU).toBe(false);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'left' });
        expect(game.players[1].isCPU).toBe(true);
    });
});

describe('送る出来事', () => {
    it('since がないときは全部、対戦の途中は新しい16件だけを送る', () => {
        const players = Array.from({ length: 3 }, (_, i) => ({ name: `p${i}`, isCPU: true }));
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
