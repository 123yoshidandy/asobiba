import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';

const snapshot = (game) => JSON.stringify({ state: game.state, commands: game.commands });

// netplay-kit が行う流れ（create → 操作 → persist → restore）を、共通部品なしでなぞる
const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = (n = 2, settings) => definition.create({
        players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isCPU: i > 0 })),
        random: createRandom(5),
        settings
    });
    const toHuman = (game) => {
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
    };

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        toHuman(game);
        const action = game.legalActions()[0];
        const ctx = ctxFor(game, 0, { ...action, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual(action);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        const restored = definition.restore(saved);
        expect(snapshot(restored)).toBe(snapshot(game));
        expect(restored.level).toBe('normal');
        expect(restored.options.size).toBe(4);
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        toHuman(game);
        const before = snapshot(game);
        [{ type: 'line', e: 99 }, { type: 'line', e: -1 }, { type: 'line' }, { type: 'proxy' }, null, 'line', { type: 'move', e: 0 }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('2人から4人で始められる', () => {
        expect(definition.minPlayers).toBe(2);
        expect(definition.maxPlayers).toBe(4);
        expect(definition.canStart).toBeUndefined();
    });

    it('設定は、CPU の強さと盤の大きさ。古い id は読み替え、範囲外は今の設定のまま', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', size: 4, rule: 'standard', shape: 'square', clock: 'none' });
        expect(definition.settings.validate({ level: 'easy' }, { level: 'normal', size: 4 })).toEqual({ level: 'easy', size: 4, rule: 'standard', shape: 'square', clock: 'none' });
        expect(definition.settings.validate({ size: 5 }, { level: 'strong', size: 4 })).toEqual({ level: 'strong', size: 5, rule: 'standard', shape: 'square', clock: 'none' });
        expect(definition.settings.validate({ level: 'hard', size: 3 }, { level: 'normal', size: 4 })).toEqual({ level: 'strong', size: 3, rule: 'standard', shape: 'square', clock: 'none' });
        expect(definition.settings.validate({ level: 5, size: 9 }, { level: 'easy', size: 3 })).toEqual({ level: 'easy', size: 3, rule: 'standard', shape: 'square', clock: 'none' });
        expect(create(2, { level: 'strong', size: 5 }).options.size).toBe(5);
        expect(create(2, undefined).options.size).toBe(4);
    });

    it('4人で全員 CPU なら、最後まで進む。ビューには同じ盤が入り、隠す情報はない', () => {
        const game = create(4, { level: 'easy', size: 3 });
        expect(game.level).toBe('easy');
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 100) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(steps).toBe(24);
        const v0 = definition.view(game, 0, {});
        expect(v0.seat).toBe(0);
        expect(v0.over).toBe(true);
        expect(definition.spectatorView(game, {})).toEqual({ ...v0, seat: null });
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
