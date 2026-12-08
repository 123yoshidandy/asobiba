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
    const create = () => definition.create({ players: [{ name: 'A' }, { name: 'B', isCPU: true }, { name: 'C', isCPU: true }], random: createRandom(5) });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        const ctx = ctxFor(game, 0, { type: 'discard', card: game.players[0].hand[0], extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', 'card']);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        const before = snapshot(game);
        [{ type: 'rockfall', card: game.players[0].hand[0], x: 0, y: 0 }, { type: 'proxy' }, null, 'discard', { type: 'discard', card: 999 }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('全員 CPU なら最後まで進む', () => {
        const game = create();
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 5000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.view(game, 0, {}).you).toBe(0);
        expect(definition.spectatorView(game, {}).role).toBe(null);
    });

    it('対戦中に部屋を出た人の席は CPU が続ける', () => {
        const game = create();
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
    });

    it('CPU の強さを部屋の設定に持ち、不明な値と設定のない旧い部屋は ふつう', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal' });
        expect(definition.settings.validate({ level: 'strong' }, { level: 'normal' })).toEqual({ level: 'strong' });
        expect(definition.settings.validate({ level: 'hard' }, { level: 'normal' })).toEqual({ level: 'strong' });
        expect(definition.settings.validate({ level: 'xyz' }, { level: 'easy' })).toEqual({ level: 'normal' });
        expect(definition.settings.validate({}, { level: 'easy' })).toEqual({ level: 'easy' });
        const players = [{ name: 'A' }, { name: 'B', isCPU: true }, { name: 'C', isCPU: true }];
        const game = definition.create({ players, random: createRandom(5), settings: { level: 'easy' } });
        expect(game.level).toBe('easy');
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).level).toBe('easy');
        // 設定を持たない旧い部屋の保存も読める
        expect(definition.restore(JSON.parse(JSON.stringify(game.persist()))).level).toBe('normal');
        expect(definition.create({ players, random: createRandom(5) }).level).toBe('normal');
    });
});
