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

const create = () => definition.create({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }], random: createRandom(5) });
const create2 = () => definition.create({ players: [{ name: 'A' }, { name: 'B' }], random: createRandom(9) });

describe('オンライン対戦のゲームの定義', () => {
    it('人数は2〜5人で、CPU も入れられる', () => {
        expect(definition.minPlayers).toBe(2);
        expect(definition.maxPlayers).toBe(5);
        expect(definition.allowCpu).toBe(true);
    });

    it('賭けは同時に受け付け、操作を記録に残す。余計な項目は記録しない', () => {
        const game = create();
        expect(game.actors()).toEqual([1, 2]);
        const ctx = ctxFor(game, 1, { type: 'bet', amount: 50, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual({ type: 'bet', amount: 50 });
        // 席2（CPU）はまだ賭けていない。人の席が賭けたあとも、定義の CPU が進める
        expect(definition.cpu.needsStep(game)).toBe(true);
        definition.cpu.step(game);
        expect(game.phase).toBe('roll');
        definition.actions.command(ctxFor(game, 0, { type: 'roll' }));
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('手番でない人の操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [[0, { type: 'bet', amount: 10 }], [1, { type: 'proxy' }], [1, null], [1, 'roll'], [1, { type: 'roll' }], [1, { type: 'next' }], [1, { type: 'bet', amount: 5 }]].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ビューはだれから見ても同じ中身（伏せる情報がない）。シードや乱数は入らない', () => {
        const game = create();
        const a = definition.view(game, 0, {});
        const b = definition.view(game, 1, {});
        const strip = (v) => ({ ...v, you: null, myLimit: 0, myChoices: [], canDouble: false });
        expect(strip(a)).toEqual(strip(b));
        expect(definition.spectatorView(game, {}).you).toBe(null);
        expect(JSON.stringify(a)).not.toMatch(/seed|random/);
        expect(definition.mark(game)).toBe(game.logs.length);
    });

    it('全員 CPU なら最後まで進む。人間の席は、人間が操作するまで止まる', () => {
        const game = create();
        game.players.forEach(p => { p.isCPU = false; });
        expect(definition.cpu.needsStep(game)).toBe(false);
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 20000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.cpu.progress(game)).toBe(game.commands.length);
    });

    it('対戦中に部屋を出た人の席は CPU が続ける。切断は待つ', () => {
        const game = create();
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 1, reason: 'left' });
        expect(game.players[1].isCPU).toBe(true);
        expect(definition.cpu.needsStep(game)).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 0, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
    });
});

describe('記録からの再現', () => {
    it('CPU が最後まで打った記録から、同じゲームを作り直せる（保存して読み込んでも同じ）', () => {
        const game = create2();
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && steps++ < 20000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        const again = definition.restore(saved);
        expect(snapshot(again)).toBe(snapshot(game));
        expect(again.winners).toEqual(game.winners);
    });

    it('途中で席が CPU に替わっても、記録からの再現は同じ（ルールは CPU かどうかに関係しない）', () => {
        const game = create2();
        definition.actions.command(ctxFor(game, 1, { type: 'bet', amount: 100 }));
        game.players[0].isCPU = true;
        let steps = 0;
        while (!definition.isOver(game) && steps++ < 20000) {
            if (game.actors().length === 0) break;
            if (game.players[game.actors()[0]].isCPU) definition.cpu.step(game);
            else definition.actions.command(ctxFor(game, game.actors()[0], game.phase === 'bet' ? { type: 'bet', amount: 20 } : game.phase === 'double' ? { type: 'double', yes: false } : game.phase === 'choice' ? { type: 'stay' } : game.phase === 'roll' ? { type: 'roll' } : { type: 'next' }));
        }
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });
});
