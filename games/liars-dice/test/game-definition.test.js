import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';

const snapshot = (game) => JSON.stringify({ players: game.players, phase: game.phase, commands: game.commands });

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
        const next = game.bid ? { count: game.bid.count + 1, face: game.bid.face } : { count: 1, face: 2 };
        const ctx = ctxFor(game, game.current, { type: 'bid', ...next, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual({ type: 'bid', ...next });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [{ type: 'bid', count: 0, face: 2 }, { type: 'bid', count: 1, face: 9 }, { type: 'proxy' }, null, 'doubt', { type: 'doubt' }].forEach(command => {
            const ctx = ctxFor(game, game.current, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('設定の検証：wild は on・off だけで、それ以外は今の値のまま。off なら1の目をワイルドにしない', () => {
        expect(definition.settings.defaults()).toEqual({ wild: 'on', spot: 'off', level: 'normal' });
        expect(definition.settings.validate({ wild: 'off' }, { wild: 'on' })).toEqual({ wild: 'off', spot: 'off', level: 'normal' });
        expect(definition.settings.validate({ wild: 'x' }, { wild: 'off' })).toEqual({ wild: 'off', spot: 'off', level: 'normal' });
        const players = [{ name: 'A' }, { name: 'B', isCPU: true }];
        expect(definition.create({ players, settings: { wild: 'off' }, random: createRandom(1) }).wild).toBe(false);
        expect(definition.create({ players, settings: { wild: 'on' }, random: createRandom(1) }).wild).toBe(true);
        expect(definition.create({ players, random: createRandom(1) }).wild).toBe(true);
    });

    it('全員 CPU なら最後まで進む。観戦者には札の中身を送らない', () => {
        const game = create();
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 20000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.view(game, 0, {}).seat).toBe(0);
        expect(definition.spectatorView(game, {}).myDice).toBe(null);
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
