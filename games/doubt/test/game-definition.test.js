import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { normalizeJoker } from '../public/js/game.js';
import { snapshot, playCards } from './helpers.js';

// netplay-kit が行う流れ（create → 操作 → persist → restore）を、共通部品なしでなぞる
const ctxFor = (game, seat, command, now = 5000) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false, now: () => now };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = (settings = definition.settings.defaults()) => definition.create({
        players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }, { name: 'D', isCPU: true }], settings, random: createRandom(5)
    });

    it('設定：ジョーカーと CPU の強さ。知らない値は読み替える', () => {
        expect(definition.settings.defaults()).toEqual({ joker: 'on', cpuLevel: 'normal', near: 'off' });
        expect(definition.settings.validate({ joker: 'off', cpuLevel: 'hard' }, definition.settings.defaults())).toEqual({ joker: 'off', cpuLevel: 'strong', near: 'off' });
        expect(definition.settings.validate({ joker: 'x' }, definition.settings.defaults())).toEqual({ joker: 'on', cpuLevel: 'normal', near: 'off' });
        expect(() => definition.settings.validate({ joker: 3 }, definition.settings.defaults())).toThrow();
        expect(normalizeJoker('off')).toBe('off');
        const game = create({ joker: 'off', cpuLevel: 'strong' });
        expect(game.options.joker).toBe('off');
        expect(game.players.flatMap(p => p.hand)).toHaveLength(52);
    });

    it('出す操作は、端末の申告ではなくサーバーの時刻を記録し、時間切れの期限が決まる', () => {
        const game = create();
        const ctx = ctxFor(game, game.turn, { type: 'play', indices: [0], at: 1, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual({ type: 'play', indices: [0], at: 5000 });
        expect(definition.deadline(game)).toBe(5000 + game.options.challengeMs);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('期限が来たら、返事をしていない人を「しない」にして進む。期限がないとき・人が残っていないときは何もしない', () => {
        const game = create();
        expect(definition.deadline(game)).toBe(null); // 出す番
        definition.actions.command(ctxFor(game, game.turn, { type: 'play', indices: [0] }));
        const waiting = game.waitingHumans();
        expect(waiting.length).toBeGreaterThan(0);
        const ctx = ctxFor(game, null, null);
        definition.onDeadline({ ...ctx, game });
        expect(ctx.ignored).toBe(false);
        expect(game.waitingHumans()).toEqual([]);
        expect(game.commands.at(-1).command.type).toBe('timeout');
        const again = ctxFor(game, null, null);
        definition.onDeadline({ ...again, game });
        expect(again.ignored).toBe(true);
    });

    it('通らない操作と知らない種類・時間切れの申告は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        const notTurn = game.players.find(p => p.id !== game.turn).id;
        [[notTurn, { type: 'play', indices: [0] }], [game.turn, { type: 'play', indices: [99] }], [game.turn, { type: 'doubt' }], [0, { type: 'timeout', seats: [1] }],
            [0, { type: 'proxy' }], [0, null], [1, 'play']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ほかの人の手札の中身と、シードは送らない。出したカードの中身も開くまで送らない', () => {
        const game = create();
        const claimant = game.turn;
        const chosen = game.players[claimant].hand.filter(c => c !== 'JK').slice(0, 2);
        playCards(game, chosen);
        game.players.forEach(p => {
            if (p.id === claimant) return;
            const text = JSON.stringify(definition.view(game, p.id, {}));
            chosen.forEach(card => expect(text.includes(`"${card}"`)).toBe(false));
            expect(text).not.toContain('seed');
        });
        expect(definition.spectatorView(game, {}).hand).toEqual([]);
        expect(JSON.stringify(definition.spectatorView(game, {}))).not.toContain(`"${chosen[0]}"`);
    });

    it('勝ち負けの記録：先に手札をなくした人が勝ち', () => {
        const game = create();
        expect(definition.result(game)).toBe(null);
        game.winner = 2;
        expect(definition.result(game)).toEqual({ winners: [2] });
    });

    it('抜けた人の席は CPU が続ける。切断は待つ', () => {
        const game = create();
        const ctx = { game, ignored: false, ignore() { this.ignored = true; } };
        definition.onPlayerGone(ctx, { seat: 0, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
        expect(game.players[0].isCPU).toBe(false);
        definition.onPlayerGone({ ...ctx, ignored: false }, { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
    });

    it('人の返事を待つあいだは CPU が返事をせず、そろえば CPU が進む', () => {
        const game = create();
        const seatOfCpu = (g) => g.players.findIndex(p => p.isCPU);
        game.turn = 0;
        // 席0（人）が出す。席1（人）が返事をするまで、CPU（席2・3）は待つ
        definition.actions.command(ctxFor(game, 0, { type: 'play', indices: [0] }));
        expect(definition.cpu.needsStep(game)).toBe(false);
        game.applyCommand(1, { type: 'pass' });
        expect(definition.cpu.needsStep(game)).toBe(true);
        expect(seatOfCpu(game)).toBe(2);
        expect(definition.cpu.step(game, { now: 6000 })).toBe(true);
    });
});

describe('送る出来事', () => {
    it('since がないときは全部、対戦の途中は新しい16件だけを送る', () => {
        const players = Array.from({ length: 4 }, (_, i) => ({ name: `p${i}`, isCPU: true }));
        let value = 7;
        const random = () => (value = value * 16807 % 2147483647) / 2147483647;
        const game = definition.create({ players, settings: definition.settings.defaults(), random, now: 0 });
        for (let i = 0; i < 1000 && game.events.length < 30; i++) definition.cpu.step(game, { random, now: i });
        const all = definition.view(game, 0, { since: null }).events;
        expect(all.length).toBeGreaterThanOrEqual(30);
        expect(definition.view(game, 0, { since: game.logTotal }).events).toEqual(all.slice(-16));
        expect(definition.spectatorView(game, { since: game.logTotal }).events).toHaveLength(16);
    });
});
