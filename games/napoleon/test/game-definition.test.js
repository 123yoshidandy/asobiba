import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { JOKER } from '../public/js/game.js';
import { snapshot } from './helpers.js';

// netplay-kit が行う流れ（create → 操作 → persist → restore）を、共通部品なしでなぞる
const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = (settings) => definition.create({
        players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }, { name: 'D', isCPU: true }, { name: 'E', isCPU: true }], settings, random: createRandom(5)
    });

    it('5人で遊ぶ', () => {
        expect(definition.minPlayers).toBe(5);
        expect(definition.maxPlayers).toBe(5);
        expect(definition.allowCpu).toBe(true);
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const ctx = ctxFor(game, 0, { type: 'bid', count: 14, suit: 'H', extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', 'count', 'suit']);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [[0, { type: 'play', card: 'AS' }], [0, { type: 'bid', count: 30, suit: 'H' }], [0, { type: 'proxy' }], [0, null], [1, 'bid'], [1, { type: 'pass' }]].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ほかの人の手札と、場の札・捨てた札は送らない。副官は、指名の札が出るまで送らない', () => {
        const game = create();
        game.applyCommand(0, { type: 'bid', count: 13, suit: 'S' });
        [1, 2, 3, 4].forEach(seat => game.applyCommand(seat, { type: 'pass' }));
        const kitty = [...game.kitty];
        const mine = new Set(game.players[0].hand); // 場の札を取ったあとの13枚
        // ナポレオンには、場の札が見える
        const own = JSON.stringify(definition.view(game, 0, {}));
        kitty.forEach(c => expect(own.includes(`"${c}"`)).toBe(true));
        // ほかの人には、手札・場の札・ナポレオンの手札のどれも見えない
        const text = JSON.stringify(definition.view(game, 1, {}));
        game.players[2].hand.forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(definition.view(game, 1, {}).kitty).toEqual([]);
        expect(text).not.toContain('"hands"');
        expect(definition.spectatorView(game, {}).hand).toEqual([]);
        // 捨てた札と副官
        const out = game.players[0].hand.slice(0, 3);
        game.applyCommand(0, { type: 'discard', cards: out });
        const holder = game.players[3].hand.find(c => c !== JOKER);
        game.applyCommand(0, { type: 'adjutant', card: holder });
        const others = JSON.stringify(definition.view(game, 4, {}));
        out.forEach(c => { if (!game.players[4].hand.includes(c)) expect(others.includes(`"${c}"`)).toBe(false); });
        const view = (seat) => definition.view(game, seat, {});
        expect(view(1).adjutant).toBeUndefined();
        expect(view(3).youAdjutant).toBe(true);
        expect(view(2).youAdjutant).toBe(false);
        expect(view(0).youAdjutant).toBe(false);
        expect(view(1).adjutantCard).toBe(holder); // 指名した札は、全員に見える
        expect(definition.spectatorView(game, {}).adjutant).toBeUndefined();
        expect(mine.size).toBe(13);
        // イベントにも、秘密は入らない
        const events = JSON.stringify(view(1).events);
        game.players[0].hand.forEach(c => { if (!game.players[1].hand.includes(c)) expect(events.includes(`"${c}"`)).toBe(false); });
    });

    it('人間が決めるまで CPU が進め、全員 CPU なら最後まで進む', () => {
        const game = create();
        let steps = 0;
        while (definition.cpu.needsStep(game) && steps++ < 30000) definition.cpu.step(game);
        expect(game.isOver() || game.actors().every(seat => !game.players[seat].isCPU)).toBe(true);
        expect(game.isOver()).toBe(false); // 席0・1 は人間なので、そこで止まる
        game.players.forEach(p => { p.isCPU = true; });
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 30000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.result(game).winners.length).toBeGreaterThan(0);
    });

    it('対戦中に部屋を出た人の席は CPU が続ける', () => {
        const game = create();
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
    });

    describe('部屋の設定', () => {
        it('既定は、3ラウンド・ルールなし・ふつう', () => {
            expect(definition.settings.defaults()).toEqual({ rounds: '3', jokerKiller: 'off', same2: 'off', firstTrick: 'off', level: 'normal' });
            const game = create();
            expect(game.options.rounds).toBe(3);
            expect(game.options.rules).toEqual({ jokerKiller: false, same2: false, firstTrick: false });
        });

        it('選んだ設定で始まり、古い強さの名前は読み替える', () => {
            const game = create({ rounds: '5', same2: 'on', level: 'expert' });
            expect(game.options.rounds).toBe(5);
            expect(game.options.rules.same2).toBe(true);
            expect(game.options.cpuLevel).toBe('strong');
        });

        it('正しくない設定は断る', () => {
            expect(() => definition.settings.validate({ rounds: '4' }, {})).toThrow();
            expect(() => definition.settings.validate({ same2: 'maybe' }, {})).toThrow();
        });
    });
});

describe('送る出来事', () => {
    it('since がないときは全部、対戦の途中は新しい16件だけを送る', () => {
        const players = Array.from({ length: 5 }, (_, i) => ({ name: `p${i}`, isCPU: true }));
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
