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
    it('ロビーの設定は盤・ゴールの決まり・券の枚数・CPU の強さ。知らない値は既定に読み替える', () => {
        const defaults = definition.settings.defaults();
        expect(defaults).toEqual({ board: 'classic', goalRule: 'exact', tickets: '2', level: 'normal' });
        expect(definition.settings.validate({ board: 'small', goalRule: 'free', tickets: '0', level: 'hard' }, defaults)).toEqual({ board: 'small', goalRule: 'free', tickets: '0', level: 'strong' });
        expect(definition.settings.validate({ board: 'zzz', goalRule: 3, tickets: '9', level: null }, defaults)).toEqual(defaults);
        expect(definition.settings.validate({ tickets: 1 }, defaults).tickets).toBe('2');
        const current = { board: 'small', goalRule: 'bounce', tickets: '1', level: 'easy' };
        expect(definition.settings.validate({}, current)).toEqual(current);
    });

    it('設定の盤・ゴールの決まり・券の枚数でゲームが始まる', () => {
        const game = create({ board: 'small', goalRule: 'free', tickets: '1', level: 'strong' });
        expect(game.options).toMatchObject({ board: 'small', goalRule: 'free', tickets: 1 });
        expect(game.players.map(p => p.tickets)).toEqual([1, 1, 1]);
        expect(game.level).toBe('strong');
        expect(definition.view(game, 0, {}).board).toBe('small');
        expect(create({}).options.tickets).toBe(2);
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const ctx = ctxFor(game, 0, { type: 'roll', extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual({ type: 'roll' });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
        expect(definition.restore(saved).level).toBe('normal');
    });

    it('手番でない人の操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [[1, { type: 'roll' }], [0, { type: 'proxy' }], [0, null], [0, 'roll'], [0, { type: 'pick', value: 0 }], [1, { type: 'pick', value: 2 }]].forEach(([seat, command]) => {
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

    it('全員 CPU なら最後まで進む。人間の席は、人間が操作するまで止まる', () => {
        const game = create();
        expect(definition.cpu.needsStep(game)).toBe(false); // 席0は人間
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 20000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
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
        [['classic', 'exact'], ['small', 'bounce'], ['small', 'free']].forEach(([board, goalRule]) => {
            const game = create({ board, goalRule, tickets: '2' });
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
