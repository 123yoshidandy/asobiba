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

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const ctx = ctxFor(game, 0, { type: 'roll', dice: 2, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual({ type: 'roll', dice: 2 });
        definition.actions.command(ctxFor(game, 0, { type: 'shut', tiles: game.combos()[0] }));
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('手番でない人の操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [[1, { type: 'roll', dice: 2 }], [0, { type: 'proxy' }], [0, null], [0, 'roll'], [0, { type: 'shut', tiles: [1] }], [0, { type: 'roll', dice: 1 }]].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ビューはだれから見ても同じ中身（伏せる情報がない）で、シードを含まない', () => {
        const game = create();
        const a = definition.view(game, 0, {});
        const b = definition.view(game, 1, {});
        expect({ ...a, you: null }).toEqual({ ...b, you: null });
        expect(definition.spectatorView(game, {}).you).toBe(null);
        expect(JSON.stringify(a)).not.toMatch(/seed/i);
    });

    it('人間の番まで CPU が進め、全員 CPU なら最後まで進む', () => {
        const game = create();
        const play = (seat) => {
            definition.actions.command(ctxFor(game, seat, { type: 'roll', dice: 2 }));
            while (game.turn === seat && !game.isOver()) {
                if (game.phase === 'pick') definition.actions.command(ctxFor(game, seat, { type: 'shut', tiles: game.combos()[0] }));
                else definition.actions.command(ctxFor(game, seat, { type: 'roll', dice: 2 }));
            }
        };
        play(0);
        play(1);
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        expect(game.turn).toBe(0);
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 3000) definition.cpu.step(game);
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

    it('CPU に代わった席の記録は、再現してもずれない（persist・restore をまたぐ）', () => {
        const game = create();
        definition.actions.command(ctxFor(game, 0, { type: 'roll', dice: 2 }));
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        let steps = 0;
        while (definition.cpu.needsStep(game) && game.actors()[0] === 0 && steps++ < 50) definition.cpu.step(game);
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        // restore すると席の isCPU は保存時の値（CPU になった席は CPU のまま）
        expect(restored.players[0].isCPU).toBe(true);
        expect(JSON.stringify(restored.commands)).toBe(JSON.stringify(game.commands));
        expect(restored.open).toEqual(game.open);
    });
});

describe('最初に動く席', () => {
    it('create に渡された firstSeat の席から始まり、保存から戻しても変わらない', () => {
        const players = [{ name: 'A' }, { name: 'B' }];
        const game = definition.create({ players, settings: definition.settings?.defaults?.() ?? {}, firstSeat: 1, random: () => 0.5, now: 0 });
        expect(game.actors()).toEqual([1]);
        const restored = definition.restore(structuredClone(definition.persist(game)));
        expect(restored.actors()).toEqual([1]);
        expect(restored.players.map(p => p.name)).toEqual(['A', 'B']);
    });
});
