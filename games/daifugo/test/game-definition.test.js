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
        players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }, { name: 'D', isCPU: true }], settings, random: createRandom(5)
    });

    it('設定の既定と検証：知らない値は断り、古い強さの名前は読み替える', () => {
        const defaults = definition.settings.defaults();
        expect(defaults).toEqual({ team: 'solo', rounds: '3', preset: 'standard', revolution: 'on', eight: 'on', fall: 'on', stairs: 'on', bind: 'off', spade3: 'off', jback: 'off', give7: 'off', throw10: 'off', skip5: 'off', rev9: 'off', ban: 'off', level: 'normal' });
        expect(definition.settings.validate({ bind: 'on', level: 'hard', extra: 1 }, defaults)).toEqual({ ...defaults, preset: 'custom', bind: 'on', level: 'strong' });
        expect(() => definition.settings.validate({ rounds: '9' }, defaults)).toThrow();
        expect(() => definition.settings.validate({ bind: 'yes' }, defaults)).toThrow();
        const game = create({ ...defaults, rounds: '5', jback: 'on', level: 'strong' });
        expect(game.options).toMatchObject({ rounds: 5, cpuLevel: 'strong' });
        expect(game.options.rules.jback).toBe(true);
    });

    it('ルールの組を選ぶと、個々のルールがまとめて切り替わる', () => {
        const { defaults, validate } = definition.settings;
        const full = validate({ preset: 'full' }, defaults());
        expect([full.preset, full.bind, full.jback, full.spade3]).toEqual(['full', 'on', 'on', 'on']);
        const beginner = validate({ preset: 'beginner' }, full);
        expect([beginner.preset, beginner.revolution, beginner.stairs]).toEqual(['beginner', 'off', 'off']);
        expect(validate({ revolution: 'on' }, beginner).preset).toBe('custom');
        // 組の項目がない前からの部屋の設定は、ルールをそのまま読む
        const { preset: _preset, ...old } = { ...defaults(), bind: 'on' };
        expect(validate({}, old)).toMatchObject({ preset: 'custom', bind: 'on' });
        expect(() => validate({ preset: 'x' }, defaults())).toThrow();
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        const seat = game.turn;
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
        const other = game.turn === 0 ? 1 : 0;
        [[other, { type: 'pass' }], [game.turn, { type: 'give', cards: [] }], [game.turn, { type: 'play', cards: ['XX'] }], [0, { type: 'proxy' }], [0, null], [1, 'pass']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ほかの人の手札は送らない', () => {
        const game = create();
        const view = definition.view(game, 0, {});
        expect(view.hand).toEqual(game.players[0].hand);
        expect(JSON.stringify(view.events).includes('"hands"')).toBe(false);
        const spectator = definition.spectatorView(game, {});
        expect(spectator.hand).toEqual([]);
        expect(spectator.give).toBe(null);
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
