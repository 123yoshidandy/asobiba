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
        players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }, { name: 'D', isCPU: true }], settings, random: createRandom(5)
    });

    it('設定：局数と CPU の強さ。知らない値は読み替える', () => {
        expect(definition.settings.defaults()).toEqual({ rounds: '3', cpuLevel: 'normal', stack: 'off', swap: 'off' });
        expect(definition.settings.validate({ rounds: '1', cpuLevel: 'hard' }, definition.settings.defaults())).toEqual({ rounds: '1', cpuLevel: 'strong', stack: 'off', swap: 'off' });
        expect(definition.settings.validate({ rounds: 'x' }, definition.settings.defaults())).toEqual({ rounds: '3', cpuLevel: 'normal', stack: 'off', swap: 'off' });
        expect(() => definition.settings.validate({ rounds: {} }, definition.settings.defaults())).toThrow();
        expect(create({ rounds: '1', cpuLevel: 'strong', stack: 'off', swap: 'off' }).rounds).toBe(1);
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const seat = game.turn;
        const card = game.playable(seat)[0];
        const command = card ? { type: 'play', card, suit: 'H', extra: 'x'.repeat(100) } : { type: 'draw', extra: 'x' };
        const ctx = ctxFor(game, seat, command);
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(card ? ['type', 'card', 'suit'] : ['type']);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        const notTurn = (game.turn + 1) % 4;
        [[notTurn, { type: 'draw' }], [game.turn, { type: 'play', card: 'ZZ' }], [game.turn, { type: 'pass' }], [0, { type: 'proxy' }], [0, null], [1, 'draw']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ほかの人の手札・山札の中身・シードは送らない', () => {
        const game = create();
        const text = JSON.stringify(definition.view(game, 0, {}));
        const open = new Set([...game.players[0].hand, ...game.discardPile]);
        [...game.players.slice(1).flatMap(p => p.hand), ...game.drawPile].filter(c => !open.has(c)).forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(text).not.toContain('seed');
        expect(definition.spectatorView(game, {}).hand).toEqual([]);
    });

    it('人の番まで CPU が進め、全員 CPU なら最後まで進む', () => {
        const game = create();
        let steps = 0;
        while (definition.cpu.needsStep(game) && steps++ < 500) definition.cpu.step(game);
        expect(definition.isOver(game) || !game.players[game.turn].isCPU).toBe(true);
        game.players.forEach(p => { p.isCPU = true; });
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 20000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
    });

    it('対戦中に部屋を出た人の席は CPU が続け、保存して読み直しても CPU のまま', () => {
        const game = create();
        const ctx = ctxFor(game, 0, null);
        definition.onPlayerGone(ctx, { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(restored.players[0].isCPU).toBe(true);
        // 切断は戻ってくるかもしれないので、席を CPU にしない
        const other = create();
        const ctx2 = ctxFor(other, 1, null);
        definition.onPlayerGone(ctx2, { seat: 1, reason: 'disconnected' });
        expect(ctx2.ignored).toBe(true);
        expect(other.players[1].isCPU).toBe(false);
    });
});

describe('送る出来事', () => {
    it('since がないときは全部、対戦の途中は新しい16件だけを送る', () => {
        const players = Array.from({ length: 2 }, (_, i) => ({ name: `p${i}`, isCPU: true }));
        const settings = definition.settings.defaults();
        const random = () => 0.3;
        const game = definition.create({ players, settings, random, now: 0 });
        for (let i = 0; i < 400 && game.events.length < 30 && !game.isOver(); i++) definition.cpu.step(game, { settings, random, now: i });
        const all = definition.view(game, 0, { since: null }).events;
        expect(all.length).toBeGreaterThanOrEqual(30);
        expect(definition.view(game, 0, { since: game.logTotal }).events).toEqual(all.slice(-16));
        expect(definition.spectatorView(game, { since: game.logTotal }).events).toHaveLength(16);
    });
});
