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
    const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B', isCPU: true }, { name: 'C', isCPU: true }], random: createRandom(5), settings });

    it('設定（強さ・回数）を、決まった形に直す', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', rounds: 3 });
        const next = definition.settings.validate({ level: 'hard', rounds: '5' }, definition.settings.defaults());
        expect(next).toEqual({ level: 'strong', rounds: 5 });
        expect(definition.settings.validate({ rounds: 99 }, next)).toEqual({ ...next, rounds: 3 });
        const game = create(next);
        expect(game.options).toMatchObject({ rounds: 5 });
        expect(game.level).toBe('strong');
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const seat = game.turn;
        const [first] = game.legalFor(seat);
        const ctx = ctxFor(game, seat, { ...first, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command).sort()).toEqual(['card', 'target', 'type']);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
        expect(definition.restore(saved).level).toBe(game.level);
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        const other = (game.turn + 1) % 3;
        [[other, { type: 'play', card: game.players[other].hand[0] }], [game.turn, { type: 'koi', call: true }], [game.turn, { type: 'proxy' }], [game.turn, null], [game.turn, 'play']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('相手の手札・山の中身・シードは送らない', () => {
        const game = create();
        const text = JSON.stringify(definition.view(game, 0, {}));
        expect(text).not.toMatch(/seed/i);
        expect(JSON.parse(text).players[1]).not.toHaveProperty('hand');
        expect(JSON.parse(text).players[2]).not.toHaveProperty('hand');
        expect(definition.spectatorView(game, {}).hand).toEqual([]);
        // 配りの後の events に付けた手札は、本人の分だけ
        const view1 = definition.view(game, 1, {});
        expect(view1.events.every(event => !('hands' in event))).toBe(true);
        expect(view1.hand).toEqual(game.players[1].hand);
    });

    it('人間が選ぶまで CPU が進め、全員 CPU なら最後まで進む', () => {
        const game = create();
        game.players[0].isCPU = true;
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 20000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.cpu.needsStep(game)).toBe(false);
    });

    it('対戦中に部屋を出た人の席は CPU が続ける。切断は待つ', () => {
        const game = create();
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 0, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
    });
});
