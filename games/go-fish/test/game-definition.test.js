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

    it('設定：CPU の強さだけ。知らない値は読み替える', () => {
        expect(definition.settings.defaults()).toEqual({ cpuLevel: 'normal' });
        expect(definition.settings.validate({ cpuLevel: 'hard' }, definition.settings.defaults())).toEqual({ cpuLevel: 'strong' });
        expect(definition.settings.validate({ cpuLevel: 'x' }, definition.settings.defaults())).toEqual({ cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ cpuLevel: 3 }, definition.settings.defaults())).toThrow();
        expect(create({ cpuLevel: 'strong' }).options.cpuLevel).toBe('strong');
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const ctx = ctxFor(game, 0, { type: 'ask', target: 1, rank: game.players[0].hand[0][0], extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', 'target', 'rank']);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        const rank = game.players[0].hand[0][0];
        [[1, { type: 'ask', target: 0, rank }], [0, { type: 'ask', target: 9, rank }], [0, { type: 'ask', target: 0, rank }], [0, { type: 'ask', target: 1 }], [0, { type: 'flip', slot: 1 }], [0, { type: 'proxy' }], [0, null], [1, 'ask']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ほかの人の手札と山札の中身、山札から引いた札（本人以外）、シードは送らない', () => {
        const game = create();
        // 席0が、席1の持っていない数字をたずねて、山札から引く
        const have1 = new Set(game.players[1].hand.map(c => c[0]));
        const rank = game.players[0].hand.map(c => c[0]).find(r => !have1.has(r));
        definition.actions.command(ctxFor(game, 0, { type: 'ask', target: 1, rank }));
        const drawn = game.events.at(-1).drawn;
        const view = definition.view(game, 1, {});
        const text = JSON.stringify(view);
        expect(view.you).toBe(1);
        expect(view.hand).toEqual(game.players[1].hand);
        expect(view.pond).toBeUndefined();
        view.players.forEach(p => expect(p.hand).toBeUndefined());
        const ask = view.events.find(e => e.type === 'ask');
        expect(ask.drew).toBe(true);
        expect(ask.drawn).toBe(null);      // 引いた札は、引いた本人にしか見せない（引き当てなら全員に見せる）
        expect(ask.hand).toEqual(game.players[1].hand);
        expect(text).not.toContain('seed');
        expect(definition.view(game, 0, {}).events.find(e => e.type === 'ask').drawn).toBe(drawn);
        // 山札の中身は、どの席にも届かない（山札の枚数だけ）
        game.pond.forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(view.pondCount).toBe(game.pond.length);
        expect(definition.spectatorView(game, {}).you).toBe(null);
        expect(definition.spectatorView(game, {}).hand).toEqual([]);
    });

    it('人の番まで CPU が進め、全員 CPU なら最後まで進む', () => {
        const game = create();
        // 席0・席1は人、席2は CPU。席0が打って、席1に回ると止まり、席1が打って、席2に回ると CPU が動く
        const first = () => ({ type: 'ask', target: game.targets()[0], rank: game.players[game.turn].hand[0][0] });
        while (game.turn === 0) definition.actions.command(ctxFor(game, 0, first()));
        while (game.turn === 1) {
            expect(definition.cpu.needsStep(game)).toBe(false);
            definition.actions.command(ctxFor(game, 1, first()));
        }
        expect(game.turn).toBe(2);
        expect(definition.cpu.needsStep(game)).toBe(true);
        let steps = 0;
        const before = definition.cpu.progress(game);
        definition.cpu.step(game);
        expect(definition.cpu.progress(game)).toBeGreaterThan(before);
        // 人2人を CPU に引き継いだら、最後まで進む
        game.players.forEach(p => { p.isCPU = true; });
        while (definition.cpu.needsStep(game) && steps++ < 3000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
    });

    it('対戦中に部屋を出た人の席は CPU が引き継ぐ。切断は待つ', () => {
        const game = create();
        const ctx = { game, ignore: () => { ctx.ignored = true; } };
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
        expect(game.players[1].isCPU).toBe(false);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'left' });
        expect(game.players[1].isCPU).toBe(true);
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
