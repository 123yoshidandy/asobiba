import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';

const snapshot = (game) => JSON.stringify({ hands: game.hands, phase: game.phase, commands: game.commands, scores: game.scores });

// netplay-kit が行う流れ（create → 操作 → persist → restore）を、共通部品なしでなぞる
const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B', isCPU: true }, { name: 'C', isCPU: true }, { name: 'D', isCPU: true }], random: createRandom(5), settings });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        const ctx = ctxFor(game, 0, { type: 'grand', call: false, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual({ type: 'grand', call: false });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [{ type: 'play', cards: [1] }, { type: 'proxy' }, null, 'pass', { type: 'pass' }, { type: 'grand', call: 'yes' }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('強さの設定がない部屋はふつう。ロビーで選んだ強さは、部屋を読み直しても残る', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal' });
        expect(create().cpuLevel).toBe('normal');
        const strong = create(definition.settings.validate({ level: 'strong' }, definition.settings.defaults()));
        expect(strong.cpuLevel).toBe('strong');
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(strong)))).cpuLevel).toBe('strong');
    });

    it('全員 CPU なら最後まで進む', () => {
        const game = create();
        // 目標点はオンラインでは 1000 点。テストを短くするために下げる
        expect(game.options.target).toBe(1000);
        game.options.target = 500;
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 100000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.view(game, 0, {}).seat).toBe(0);
        expect(definition.spectatorView(game, {}).hand).toBe(null);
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
