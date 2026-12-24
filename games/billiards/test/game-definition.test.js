import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';

const snapshot = (game) => JSON.stringify({ state: game.state, commands: game.commands });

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
    const humanSeat = 0;
    // CPU が操作できるうちは進める
    const toHuman = (game) => {
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
    };
    // 人の席の番まで進める
    const toMyTurn = (game) => {
        toHuman(game);
        expect(game.current).toBe(humanSeat);
    };
    const cueMove = { type: 'shoot', dx: 0, dy: -1, power: 60, spin: 0 };

    it('2人で始める。CPU で埋められる。全員に盤面が見えるので、完全情報として宣言する', () => {
        expect(definition.minPlayers).toBe(2);
        expect(definition.maxPlayers).toBe(2);
        expect(definition.allowCpu).toBe(true);
        expect(definition.perfectInformation).toBe(true);
    });

    it('打つ操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        toMyTurn(game);
        const ctx = ctxFor(game, 0, { ...cueMove, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(expect.arrayContaining(['type', 'dx', 'dy', 'power', 'spin']));
        expect(game.commands.at(-1).command.extra).toBeUndefined();
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        const restored = definition.restore(saved);
        expect(snapshot(restored)).toBe(snapshot(game));
        expect(restored.level).toBe('normal');
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        toMyTurn(game);
        const before = snapshot(game);
        [{ type: 'proxy' }, null, 'shoot', { type: 'shoot', dx: 0, dy: 0, power: 50, spin: 0 }, { ...cueMove, power: 500 }, { ...cueMove, cue: { x: 63, y: 10 } }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected, JSON.stringify(command)).toBeTruthy();
        });
        // 相手の番に、打とうとしても断る
        const wrong = ctxFor(game, 1, cueMove);
        definition.actions.command(wrong);
        expect(wrong.rejected).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('部屋の設定：CPU の強さとゲーム', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', variant: 'nine' });
        expect(definition.settings.validate({ level: 'easy' }, { level: 'normal' })).toEqual({ level: 'easy', variant: 'nine' });
        // 旧い id は読み替える。型の違う値は今の設定のまま
        expect(definition.settings.validate({ level: 'hard' }, { level: 'normal' }).level).toBe('strong');
        expect(definition.settings.validate({ level: 5 }, { level: 'easy' })).toEqual({ level: 'easy', variant: 'nine' });
        const game = create({ level: 'strong' });
        expect(game.level).toBe('strong');
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).level).toBe('strong');
    });

    it('全員 CPU なら、ブレイクから終局まで CPU が進める', () => {
        const game = create({ level: 'easy' });
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 400) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(steps).toBeGreaterThan(5);
        expect(definition.view(game, 0, {}).over).toBe(true);
        expect(definition.cpu.progress(game)).toBe(game.commands.length);
    });

    it('ビューには、盤面と直近の1打の軌道が入り、シードも記録も入らない', () => {
        const game = create();
        toMyTurn(game);
        definition.actions.command(ctxFor(game, 0, cueMove));
        const view = definition.view(game, 0, {});
        expect(view.lastShot.tracks.length).toBeGreaterThan(0);
        expect(view.balls).toHaveLength(10);
        const json = JSON.stringify(view);
        expect(json).not.toContain('seed');
        expect(json).not.toContain('commands');
        // 観戦者がいなくても、人の席のビューは相手の席と同じ盤面
        expect(definition.view(game, 1, {}).balls).toEqual(view.balls);
    });

    it('対戦中に部屋を出た人の席は CPU が続ける（切断は戻ってくるかもしれないので待つ）', () => {
        const game = create();
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        toHuman(game);
        expect(definition.isOver(game) || game.commands.length > 0).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
    });

    it('抜けた席が CPU になる前後で、記録の再現がずれない（persist が isCPU を保存する）', () => {
        const game = create();
        toMyTurn(game);
        definition.actions.command(ctxFor(game, 0, cueMove));
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(restored.players[0].isCPU).toBe(true);
        expect(snapshot(restored)).toBe(snapshot(game));
    });
});
