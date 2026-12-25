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
    const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B', isCPU: true }], settings, random: createRandom(5) });

    it('部屋の設定：CPU の強さと目標のゲーム点。古い強さの名前は読み替え、知らない目標は7点', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', target: 7 });
        expect(definition.settings.validate({ level: 'hard', target: 5 }, definition.settings.defaults())).toEqual({ level: 'strong', target: 5 });
        expect(definition.settings.validate({ level: 'x' }, definition.settings.defaults())).toEqual({ level: 'normal', target: 7 });
        expect(() => definition.settings.validate({ target: 10 }, definition.settings.defaults())).toThrow();
        const game = create({ level: 'strong', target: 3 });
        expect(game.options.target).toBe(3);
        expect(game.options.cpuLevel).toBe('strong');
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const seat = game.turn;
        const card = game.players[seat].hand[0];
        const ctx = ctxFor(game, seat, { type: 'play', card, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', 'card']);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        const other = 1 - game.turn;
        [[game.turn, { type: 'play', card: '9X' }], [game.turn, { type: 'swap' }], [game.turn, { type: 'proxy' }], [game.turn, null],
            [other, { type: 'close' }], [game.turn, 'play']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('相手の手札と山札の中身は送らない', () => {
        const game = create();
        const text = JSON.stringify(definition.view(game, 0, {}));
        game.players[1].hand.forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        game.stock.slice(0, -1).forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(definition.spectatorView(game, {}).hand).toEqual([]);
    });

    it('人間が決めるまで CPU が進め、全員 CPU なら最後まで進む', () => {
        const game = create({ level: 'easy', target: 3 });
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 20000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.result(game).winners.length).toBe(1);
    });

    it('人の番になったら CPU は止まる', () => {
        const game = create();
        let steps = 0;
        while (definition.cpu.needsStep(game) && steps++ < 50) definition.cpu.step(game);
        expect(game.players[game.actors()[0]].isCPU).toBe(false);
    });

    it('対戦中に部屋を出た人の席は CPU が続ける', () => {
        const game = create();
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
    });
});

describe('送る出来事', () => {
    it('since がないときは全部、対戦の途中は新しい16件だけを送る', () => {
        const players = Array.from({ length: 2 }, (_, i) => ({ name: `p${i}`, isCPU: true }));
        let value = 7;
        const random = () => (value = value * 16807 % 2147483647) / 2147483647;
        const game = definition.create({ players, settings: definition.settings.defaults(), random, now: 0 });
        for (let i = 0; i < 1000 && game.events.length < 30; i++) definition.cpu.step(game, { random, now: i });
        const all = definition.view(game, 0, { since: null }).events;
        expect(all.length).toBeGreaterThanOrEqual(30);
        expect(definition.view(game, 0, { since: game.logTotal }).events).toEqual(all.slice(-16));
        expect(definition.spectatorView(game, { since: game.logTotal }).events).toHaveLength(16);
    });

    it('終局のあとも、結果の窓が読む dealEnd が届く', () => {
        const players = Array.from({ length: 2 }, (_, i) => ({ name: `p${i}`, isCPU: true }));
        let value = 7;
        const random = () => (value = value * 16807 % 2147483647) / 2147483647;
        const game = definition.create({ players, settings: definition.settings.defaults(), random, now: 0 });
        for (let i = 0; i < 20000 && !definition.isOver(game); i++) definition.cpu.step(game, { random, now: i });
        expect(definition.isOver(game)).toBe(true);
        const events = definition.view(game, 0, { since: game.logTotal }).events;
        expect(events.some(event => event.type === 'dealEnd')).toBe(true);
    });
});
