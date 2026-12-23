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

const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }], random: createRandom(5), settings });

describe('オンライン対戦のゲームの定義', () => {
    it('ロビーの設定：遊び方と CPU の強さ。知らない値は既定に直す', () => {
        const defaults = definition.settings.defaults();
        expect(defaults).toEqual({ variant: 'classic', level: 'normal' });
        expect(definition.settings.validate({ variant: 'big' }, defaults)).toEqual({ variant: 'big', level: 'normal' });
        expect(definition.settings.validate({ level: 'hard' }, defaults)).toEqual({ variant: 'classic', level: 'strong' });
        expect(definition.settings.validate({ variant: 'zzz', level: 'zzz' }, { variant: 'big', level: 'easy' })).toEqual({ variant: 'classic', level: 'normal' });
    });

    it('設定の遊び方で始まる。CPU の強さは記録とは別に持ち、保存して読み込んでも残る', () => {
        const game = create({ variant: 'big', level: 'strong' });
        expect(game.options.variant).toBe('big');
        expect(game.diceCount).toBe(2);
        expect(game.level).toBe('strong');
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(definition.restore(saved).level).toBe('strong');
        expect(definition.restore({ ...saved, level: undefined }).level).toBe('normal');
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const ctx = ctxFor(game, 0, { type: 'roll', extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual({ type: 'roll' });
        if (game.turn === 0 && game.turnPoints > 0) {
            definition.actions.command(ctxFor(game, 0, { type: 'hold', junk: 1 }));
            expect(game.commands.at(-1).command).toEqual({ type: 'hold' });
        }
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('手番でない人の操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [[1, { type: 'roll' }], [0, { type: 'proxy' }], [0, null], [0, 'roll'], [0, { type: 'hold' }], [0, { type: 'take' }]].forEach(([seat, command]) => {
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
        expect({ ...a, you: null }).toEqual({ ...b, you: null });
        expect(definition.spectatorView(game, {}).you).toBe(null);
        expect(JSON.stringify(a)).not.toMatch(/seed|random/);
    });

    it('全員 CPU なら最後まで進む（どの遊び方・強さでも）。人間の席は、人間が操作するまで止まる', () => {
        ['intro', 'classic', 'big'].forEach((variant, i) => {
            const game = create({ variant, level: ['easy', 'normal', 'strong'][i] });
            expect(definition.cpu.needsStep(game)).toBe(false); // 席0は人間
            game.players.forEach(p => { p.isCPU = true; });
            let steps = 0;
            while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 20000) definition.cpu.step(game);
            expect(definition.isOver(game)).toBe(true);
        });
    });

    it('対戦中に部屋を出た人の席は CPU が続ける。切断は待つ', () => {
        const game = create();
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        expect(definition.cpu.needsStep(game)).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
    });
});

describe('記録からの再現', () => {
    it('CPU が最後まで打った記録から、同じゲームを作り直せる（保存して読み込んでも同じ）', () => {
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B' }], random: createRandom(9), settings: { variant: 'classic', level: 'normal' } });
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && steps++ < 20000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        const again = definition.restore(saved);
        expect(snapshot(again)).toBe(snapshot(game));
        expect(again.winners).toEqual(game.winners);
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
