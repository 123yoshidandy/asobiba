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

const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B', isCPU: true }], random: createRandom(5), settings });
const take = (pile, count, extra = {}) => ({ type: 'take', pile, count, ...extra });

describe('オンライン対戦のゲームの定義', () => {
    it('2人用。ロビーの設定の既定は、3山・標準・ふつう・上限なし・CPU ふつう', () => {
        expect(definition.minPlayers).toBe(2);
        expect(definition.maxPlayers).toBe(2);
        expect(definition.settings.defaults()).toEqual({ piles: 3, layout: 'standard', maxStones: 7, rule: 'normal', limit: 0, level: 'normal', clock: 'none' });
    });

    it('設定の検査：知らない値は今の値（なければ既定）に直し、古い強さの名前は読み替える', () => {
        const defaults = definition.settings.defaults();
        expect(definition.settings.validate({ rule: 'misere', piles: 5, limit: 3 }, defaults)).toMatchObject({ rule: 'misere', piles: 5, limit: 3 });
        expect(definition.settings.validate({ level: 'hard' }, defaults).level).toBe('strong');
        expect(definition.settings.validate({ piles: 99, rule: 'zzz', limit: 7, layout: 1, level: 'zzz', maxStones: 3 }, { ...defaults, piles: 4 }))
            .toEqual({ piles: 3, layout: 'standard', maxStones: 7, rule: 'normal', limit: 0, level: 'normal', clock: 'none' });
        expect(definition.settings.validate({}, { ...defaults, rule: 'misere', limit: 2 })).toMatchObject({ rule: 'misere', limit: 2 });
    });

    it('設定どおりに始まる。CPU の強さは記録とは別に持ち、保存して読み込んでも残る', () => {
        const game = create({ piles: 4, layout: 'standard', rule: 'misere', limit: 3, level: 'strong' });
        expect(game.piles).toEqual([1, 3, 5, 7]);
        expect(game.misere).toBe(true);
        expect(game.limit).toBe(3);
        expect(game.level).toBe('strong');
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(definition.restore(saved).level).toBe('strong');
        expect(definition.restore({ ...saved, level: undefined }).level).toBe('normal');
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const ctx = ctxFor(game, 0, take(2, 3, { extra: 'x'.repeat(100) }));
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual({ type: 'take', pile: 2, count: 3 });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('手番でない人の操作・知らない種類・通らない手は断り、状態を変えない', () => {
        const game = create({ limit: 2 });
        const before = snapshot(game);
        [[1, take(0, 1)], [0, { type: 'pass' }], [0, null], [0, 'take'], [0, take(0, 3)], [0, take(7, 1)], [0, take(0, 0)]].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected, JSON.stringify(command)).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ビューはだれから見ても同じ中身（伏せる情報がない）。シードや乱数は入らない', () => {
        const game = create({ layout: 'random' });
        const a = definition.view(game, 0, {});
        const b = definition.view(game, 1, {});
        expect({ ...a, you: null }).toEqual({ ...b, you: null });
        expect(definition.spectatorView(game, {}).you).toBe(null);
        expect(JSON.stringify(a)).not.toMatch(/"seed"|rng/i);
    });

    it('全員 CPU なら最後まで進む（どの設定・強さでも）。人間の席は、人間が操作するまで止まる', () => {
        [{ level: 'easy' }, { level: 'normal', rule: 'misere' }, { level: 'strong', limit: 3, piles: 5 }, { level: 'strong', rule: 'misere', limit: 2, layout: 'random' }].forEach(settings => {
            const game = create(settings);
            expect(definition.cpu.needsStep(game)).toBe(false); // 席0は人間
            game.players.forEach(p => { p.isCPU = true; });
            let steps = 0;
            while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 1000) definition.cpu.step(game);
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
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B' }], random: createRandom(9), settings: { rule: 'misere', layout: 'random', piles: 4, level: 'normal' } });
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && steps++ < 1000) definition.cpu.step(game);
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
