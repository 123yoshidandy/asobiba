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
    const create = () => definition.create({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }], random: createRandom(5) });

    it('操作を受け付け、記録から同じ状態を再現できる', () => {
        let game = create();
        const seat = game.current;
        const ctx = ctxFor(game, seat, { type: 'reserve', level: 2, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual({ type: 'reserve', level: 2 }); // 余計な項目は記録しない
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [{ type: 'take', tokens: { gold: 1 } }, { type: 'proxy' }, null, 'take'].forEach(command => {
            const ctx = ctxFor(game, game.current, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        const other = ctxFor(game, (game.current + 1) % 3, { type: 'pass' });
        definition.actions.command(other);
        expect(other.rejected).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('CPU の番を最後まで進められ、ビューは席ごとに作れる', () => {
        const game = create();
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 3000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        const view = definition.view(game, 1, { since: 0 });
        expect(view.you).toBe(1);
        expect(definition.spectatorView(game, {}).you).toBe(null);
    });

    it('対戦中に部屋を出た人の席は CPU が続ける', () => {
        const game = create();
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        const ctx2 = ctxFor(game, null, null);
        definition.onPlayerGone(ctx2, { seat: 1, reason: 'disconnected' });
        expect(ctx2.ignored).toBe(true);
        expect(game.players[1].isCPU).toBe(false);
    });

    it('CPU の強さを部屋の設定に持ち、不明な値と設定のない旧い部屋は ふつう', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal' });
        expect(definition.settings.validate({ level: 'strong' }, { level: 'normal' })).toEqual({ level: 'strong' });
        expect(definition.settings.validate({ level: 'hard' }, { level: 'normal' })).toEqual({ level: 'strong' });
        expect(definition.settings.validate({ level: 'xyz' }, { level: 'easy' })).toEqual({ level: 'normal' });
        expect(definition.settings.validate({}, { level: 'easy' })).toEqual({ level: 'easy' });
        const players = [{ name: 'A' }, { name: 'B', isCPU: true }];
        const game = definition.create({ players, random: createRandom(5), settings: { level: 'easy' } });
        expect(game.level).toBe('easy');
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).level).toBe('easy');
        // 設定を持たない旧い部屋の保存も読める
        const old = game.persist();
        expect(definition.restore(JSON.parse(JSON.stringify(old))).level).toBe('normal');
        expect(definition.create({ players, random: createRandom(5) }).level).toBe('normal');
    });
});
