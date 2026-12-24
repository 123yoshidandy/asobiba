import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';

const snapshot = (game) => JSON.stringify({ state: game.state, commands: game.commands });
const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = (settings, n = 3) => definition.create({
        players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isCPU: i > 0 })),
        random: createRandom(5),
        settings
    });
    // CPU の番のあいだは進める
    const toHuman = (game) => {
        while (!definition.isOver(game) && definition.cpu.needsStep(game)) definition.cpu.step(game);
    };

    it('2〜4人で始める。CPU で埋められる', () => {
        expect([definition.minPlayers, definition.maxPlayers, definition.allowCpu]).toEqual([2, 4, true]);
    });

    it('振る・動かす操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        toHuman(game);
        const roll = ctxFor(game, 0, { type: 'roll', extra: 'x'.repeat(100) });
        definition.actions.command(roll);
        expect(roll.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual({ type: 'roll' });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
        expect(definition.restore(saved).level).toBe('normal');
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        toHuman(game);
        const before = snapshot(game);
        [{ type: 'move', piece: 0 }, { type: 'proxy' }, null, 'roll'].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        const late = ctxFor(game, 1, { type: 'roll' });
        definition.actions.command(late);
        expect(late.rejected).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('部屋の設定：CPU の強さ・6が3回続いたら無効・ぴったりでなくてもゴール', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', voidSixes: true, looseGoal: false, teams: false });
        expect(definition.settings.validate({ level: 'easy' }, definition.settings.defaults()).level).toBe('easy');
        expect(definition.settings.validate({ voidSixes: false }, definition.settings.defaults()).voidSixes).toBe(false);
        expect(definition.settings.validate({ level: 'hard', looseGoal: true }, definition.settings.defaults())).toEqual({ level: 'strong', voidSixes: true, looseGoal: true, teams: false });
        expect(definition.settings.validate({ level: 5, voidSixes: 'no' }, { level: 'easy', voidSixes: false, looseGoal: true })).toEqual({ level: 'easy', voidSixes: false, looseGoal: true, teams: false });
        const game = create({ level: 'strong', looseGoal: true });
        expect(game.level).toBe('strong');
        expect(game.options.looseGoal).toBe(true);
    });

    it('全員 CPU なら、終局まで CPU が進める', () => {
        const game = create({ level: 'easy' }, 4);
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 6000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.view(game, 0, {}).over).toBe(true);
    });

    it('ビューにシードも操作の記録も入らない', () => {
        const game = create();
        const view = definition.view(game, 0, {});
        expect(JSON.stringify(view)).not.toMatch(/seed|commands/);
    });

    it('対戦中に部屋を出た人の席は CPU が続ける。切断は待つ', () => {
        const game = create();
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
    });
});
