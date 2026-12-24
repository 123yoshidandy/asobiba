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
    const create = (settings = { count: 40, level: 'strong' }) => definition.create({
        players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }], random: createRandom(5), settings
    });

    it('部屋の設定（枚数と CPU の強さ）を読み、知らない値は直す', () => {
        expect(definition.settings.defaults()).toEqual({ count: 52, level: 'normal', triple: false, swap: false });
        expect(definition.settings.validate({ count: 24 }, { count: 52, level: 'normal' })).toEqual({ count: 24, level: 'normal', triple: false, swap: false });
        expect(definition.settings.validate({ count: 99, level: 'hard' }, { count: 40, level: 'easy' })).toEqual({ count: 52, level: 'strong', triple: false, swap: false });
        const game = create();
        expect(game.cards.length).toBe(40);
        expect(game.level).toBe('strong');
        expect(create(null).cards.length).toBe(52);
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        game.players.forEach(p => { p.isCPU = false; });
        const ctx = ctxFor(game, game.turn, { type: 'flip', index: 3, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', 'index']);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        const restored = definition.restore(saved);
        expect(snapshot(restored)).toBe(snapshot(game));
        expect(restored.level).toBe('strong');
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        const other = (game.turn + 1) % 3;
        [[other, { type: 'flip', index: 0 }], [game.turn, { type: 'flip', index: 99 }], [game.turn, { type: 'proxy' }], [game.turn, null], [game.turn, 'flip']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('伏せた札の中身とシードは送らない', () => {
        const game = create();
        [definition.view(game, 0, {}), definition.spectatorView(game, {})].forEach(view => {
            const text = JSON.stringify(view);
            game.cards.forEach(card => expect(text.includes(`"${card}"`)).toBe(false));
            expect(text).not.toContain('seed');
            expect(view.cards).toBeUndefined();
        });
        expect(definition.spectatorView(game, {}).you).toBe(null);
    });

    it('人間の番まで CPU が進め、全員 CPU なら最後まで進む', () => {
        const game = create();
        let steps = 0;
        while (definition.cpu.needsStep(game) && steps++ < 5000) definition.cpu.step(game);
        if (!definition.isOver(game)) expect(game.players[game.turn].isCPU).toBe(false);
        game.players.forEach(p => { p.isCPU = true; });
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
