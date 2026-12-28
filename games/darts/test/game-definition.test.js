import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { exact } from './helpers.js';

const snapshot = (game) => JSON.stringify({ state: game.state, commands: game.commands });

// netplay-kit が行う流れ（create → 操作 → persist → restore）を、共通部品なしでなぞる
const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.random = createRandom(9);
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = (settings, count = 2) => definition.create({
        players: Array.from({ length: count }, (_, i) => ({ name: `P${i}`, isCPU: i > 0 })),
        random: createRandom(5),
        settings
    });
    const toHuman = (game) => {
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
    };

    it('2〜4人で始める。CPU で埋められる', () => {
        expect(definition.minPlayers).toBe(2);
        expect(definition.maxPlayers).toBe(4);
        expect(definition.allowCpu).toBe(true);
    });

    it('ロビーの設定：既定と、読み替え（知らない値は既定）', () => {
        const d = definition.settings.defaults();
        expect(d).toEqual({ level: 'normal', mode: '01', start: 501, doubleOut: false });
        expect(definition.settings.validate({ mode: 'cricket', level: 'hard' }, d)).toEqual({ level: 'strong', mode: 'cricket', start: 501, doubleOut: false });
        expect(definition.settings.validate({ start: 12345, mode: 'zzz', doubleOut: 'x' }, d)).toEqual(d);
        expect(definition.settings.validate({ start: 301, doubleOut: true }, d)).toMatchObject({ start: 301, doubleOut: true });
    });

    it('設定どおりに始まり、強さを持つ', () => {
        const game = create({ level: 'strong', mode: 'countup', start: 701, doubleOut: true });
        expect(game.options).toMatchObject({ mode: 'countup', start: 701, doubleOut: true });
        expect(game.level).toBe('strong');
    });

    it('投げる操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        toHuman(game);
        const seat = game.current;
        const throwing = ctxFor(game, seat, { ...exact(0, -103), extra: 'x'.repeat(100) });
        definition.actions.command(throwing);
        expect(throwing.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command).sort()).toEqual(['seed', 'spread', 'type', 'x', 'y']);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        const restored = definition.restore(saved);
        expect(snapshot(restored)).toBe(snapshot(game));
        expect(restored.level).toBe('normal');
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        toHuman(game);
        const before = snapshot(game);
        const other = 1;
        [exact(0, 0), { type: 'proxy' }, null, 'throw', { type: 'throw', x: 1 }].forEach((command, i) => {
            const ctx = ctxFor(game, i === 0 ? other : 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ビューには、乱数のシードも記録も入らず、全員の得点と投げた位置が入る', () => {
        const game = create({ mode: 'cricket' });
        toHuman(game);
        definition.actions.command(ctxFor(game, game.current, exact(0, -103)));
        const view = definition.view(game, 0);
        const text = JSON.stringify(view);
        expect(text).not.toMatch(/"seed"|"commands"/);
        expect(view.players[0].marks).toBeTruthy();
        expect(view.mode).toBe('cricket');
        expect(definition.spectatorView(game).seat).toBeNull();
        expect(JSON.stringify(definition.spectatorView(game))).not.toMatch(/"seed"|"commands"/);
    });

    it('抜けた席は CPU が引き継ぐ（切断は待つ・終わったあとは何もしない）', () => {
        const game = create(undefined, 3);
        game.players[1].isCPU = false;
        const ctx = ctxFor(game, 1, null);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'left' });
        expect(game.players[1].isCPU).toBe(true);
        const ctx2 = ctxFor(game, 0, null);
        game.players[0].isCPU = false;
        definition.onPlayerGone(ctx2, { seat: 0, reason: 'disconnect' });
        expect(ctx2.ignored).toBe(true);
        expect(game.players[0].isCPU).toBe(false);
    });

    it('結果：勝った席の一覧（引き分けは全員）', () => {
        const game = create();
        game.finish([0, 1], 'limit');
        expect(definition.result(game)).toEqual({ winners: [0, 1] });
        expect(definition.isOver(game)).toBe(true);
    });
});

describe('投げる乱数', () => {
    it('端末が送った値は使わず、サーバーで引いた値を記録する', () => {
        const game = definition.create({
            players: [{ name: 'A', isCPU: false }, { name: 'B', isCPU: false }],
            random: createRandom(5),
            settings: {}
        });
        definition.actions.command(ctxFor(game, game.current, { ...exact(0, -103), seed: 1 }));
        expect(game.commands.at(-1).command.seed).not.toBe(1);
    });
});
