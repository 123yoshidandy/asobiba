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
    const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }], random: createRandom(5), settings });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const seat = game.turn;
        const ctx = ctxFor(game, seat, { type: 'play', card: game.players[seat].hand[0], target: game.legalFor(seat)[0].target, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', 'card', 'target']);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        const me = game.turn;
        const other = (me + 1) % 3;
        [[me, { type: 'draw' }], [other, { type: 'play', card: game.players[other].hand[0] }], [me, { type: 'play', card: 'ZZ' }], [me, { type: 'proxy' }], [me, null], [other, 'play']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('部屋の設定（CPU の強さ）が、ゲームと保存に入る。古い名前は読み替える', () => {
        const game = create({ level: 'strong' });
        expect(game.level).toBe('strong');
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(restored.level).toBe('strong');
        expect(definition.settings.validate({ level: 'hard' }, definition.settings.defaults())).toEqual({ level: 'strong' });
        expect(definition.settings.validate({}, definition.settings.defaults())).toEqual({ level: 'normal' });
    });

    it('ほかの人の手札は送らない', () => {
        const game = create();
        const text = JSON.stringify(definition.view(game, 0, {}));
        game.players[1].hand.forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(definition.spectatorView(game, {}).hand).toEqual([]);
    });

    it('人間の番までは CPU が進め、全員 CPU なら最後まで進む', () => {
        const game = create();
        game.players[game.turn].isCPU = false;
        expect(definition.cpu.needsStep(game)).toBe(false);
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 60000) definition.cpu.step(game);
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
