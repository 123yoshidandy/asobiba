import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';

const snapshot = (game) => JSON.stringify({ state: game.state, commands: game.commands });
const MIDDLE = { type: 'throw', aim: 0, power: 0.52, curl: 'in', sweeps: [] };

// netplay-kit が行う流れ（create → 操作 → persist → restore）を、共通部品なしでなぞる
const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = (settings) => definition.create({
        players: [{ name: 'P0', isCPU: false }, { name: 'P1', isCPU: true }],
        random: createRandom(5),
        settings
    });
    // CPU の番のうちは進める
    const toHuman = (game) => {
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
    };

    it('2人で始める。CPU で埋められる。隠れた情報も先の乱数もない', () => {
        expect(definition.minPlayers).toBe(2);
        expect(definition.maxPlayers).toBe(2);
        expect(definition.allowCpu).toBe(true);
        expect(definition.perfectInformation).toBe(true);
    });

    it('投げの操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        toHuman(game);
        const ctx = ctxFor(game, 0, { ...MIDDLE, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual(MIDDLE);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        const restored = definition.restore(saved);
        expect(snapshot(restored)).toBe(snapshot(game));
        expect(restored.level).toBe('normal');
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        toHuman(game);
        const before = snapshot(game);
        [{ ...MIDDLE, power: 5 }, { type: 'proxy' }, null, 'throw', { type: 'place' }, { ...MIDDLE, curl: 'x' }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        // 相手の番の操作も断る
        const ctx = ctxFor(game, 1, MIDDLE);
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe('あなたの番ではありません');
        expect(snapshot(game)).toBe(before);
    });

    it('部屋の設定：CPU の強さ', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', mode: 'standard' });
        expect(definition.settings.validate({ level: 'easy' }, { level: 'normal' })).toEqual({ level: 'easy', mode: 'standard' });
        // 旧い id は読み替える。型の違う値は今の設定のまま
        expect(definition.settings.validate({ level: 'hard' }, { level: 'normal' }).level).toBe('strong');
        expect(definition.settings.validate({ level: 5 }, { level: 'easy' })).toEqual({ level: 'easy', mode: 'standard' });
        const game = create({ level: 'strong' });
        expect(game.level).toBe('strong');
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).level).toBe('strong');
    });

    it('全員 CPU なら、終局まで CPU が進める。結果は勝った席（引き分けは全員）', () => {
        const game = create({ level: 'easy' });
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 100) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        const result = definition.result(game);
        expect(result.winners.length).toBeGreaterThanOrEqual(1);
        expect(result.totals).toEqual(game.state.totals);
        expect(definition.view(game, 0, {}).over).toBe(true);
    });

    it('ビューにシードも操作の記録も入らない。出来事には、同じ物理で軌道をなぞれる情報が入る', () => {
        const game = create();
        toHuman(game);
        definition.actions.command(ctxFor(game, 0, MIDDLE));
        const view = definition.view(game, 0, {});
        expect(JSON.stringify(view)).not.toMatch(/seed|commands/i);
        const e = view.events.find(ev => ev.type === 'throw');
        expect(e).toMatchObject({ seat: 0, shot: { aim: 0, power: 0.52, curl: 'in', sweeps: [] } });
        expect(e.after).toEqual(view.stones);
        expect(JSON.stringify(definition.spectatorView(game, {}))).not.toMatch(/seed|commands/i);
    });

    it('対戦中に部屋を出た人の席は CPU が続ける', () => {
        const game = create();
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        toHuman(game);
        expect(definition.isOver(game)).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
    });
});
