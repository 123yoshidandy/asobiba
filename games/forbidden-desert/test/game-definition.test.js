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

    it('難易度の設定を受け、知らない値は前の値のままにする', () => {
        expect(create({ level: 'legendary' }).meter).toBe(3);
        expect(create().options.level).toBe('normal');
        expect(definition.settings.validate({ level: 'x' }, { level: 'novice' })).toEqual({ level: 'novice', windUp: 0 });
    });

    it('風速アップの設定を受け、不正な値は前の値のままにする。始まりの目盛りに足される', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', windUp: 0 });
        expect(create({ level: 'normal', windUp: 2 }).meter).toBe(3);
        expect(create({ level: 'normal', windUp: 9 }).options).not.toHaveProperty('windUp');
        expect(definition.settings.validate({ windUp: 3 }, { level: 'novice', windUp: 0 })).toEqual({ level: 'novice', windUp: 3 });
        expect(definition.settings.validate({ windUp: 7 }, { level: 'novice', windUp: 1 })).toEqual({ level: 'novice', windUp: 1 });
        expect(definition.settings.validate({}, { level: 'novice' })).toEqual({ level: 'novice', windUp: 0 });
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const ctx = ctxFor(game, game.current, { type: 'excavate', extra: 'x'.repeat(50) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type']);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        const other = (game.current + 1) % 3;
        [{ type: 'excavate' }, { type: 'pass' }, { type: 'nope' }, null, 'pass', { type: 'proxy' }].forEach(command => {
            const ctx = ctxFor(game, other, command);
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
        expect(definition.view(game, 0, {}).result).toEqual(game.result);
    });

    it('対戦中に部屋を出た人の席は CPU が続け、保存と再現のあとも CPU のまま', () => {
        const game = create();
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(definition.restore(saved).players[0].isCPU).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
    });
});
