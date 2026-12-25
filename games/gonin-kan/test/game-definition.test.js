import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { JOKER } from '../public/js/game.js';
import { snapshot, setupPlay } from './helpers.js';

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
        const seat = game.turn;
        const card = game.legalFor(seat)[0];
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
        const other = (game.turn + 1) % 5;
        [[other, { type: 'play', card: game.players[other].hand[0] }], [game.turn, { type: 'play', card: 'XX' }], [game.turn, { type: 'proxy' }], [game.turn, null], [1, 'play']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ほかの人の手札と、関係は送らない。本人にだけ、自分が関係か・相方がだれかを送る', () => {
        const game = create();
        const view = (seat) => definition.view(game, seat, {});
        const [a, b] = game.kankei;
        expect(view(a).youKankei).toBe(true);
        expect(view(a).partner).toBe(b);
        expect(view(b).partner).toBe(a);
        const outsider = [0, 1, 2, 3, 4].find(s => !game.isKankei(s));
        expect(view(outsider).youKankei).toBe(false);
        expect(view(outsider).partner).toBe(null);
        expect(view(outsider).revealed).toEqual([]);
        const text = JSON.stringify(view(outsider));
        game.players.filter(p => p.id !== outsider).forEach(p => p.hand.forEach(c => {
            if (!game.players[outsider].hand.includes(c)) expect(text.includes(`"${c}"`)).toBe(false);
        }));
        expect(text).not.toContain('"hands"');
        expect(text).not.toContain('"kankei"');
        // 観戦者には、手札も関係もない
        const spectator = definition.spectatorView(game, {});
        expect(spectator.hand).toEqual([]);
        expect(spectator.youKankei).toBe(false);
        expect(spectator.partner).toBe(null);
        expect(JSON.stringify(spectator)).not.toContain('"kankei"');
    });

    it('ジョーカーを出すと、出した人が関係だとわかり、全員のビューに入る', () => {
        const game = create();
        setupPlay(game, { hands: [['3D', 'KD'], [JOKER, '4D'], ['5D', '2S'], ['6D', '7S'], ['7D', '8S']], kankei: [1, 3], turn: 0, trickNo: 9 });
        definition.actions.command(ctxFor(game, 0, { type: 'play', card: '3D' }));
        const ctx = ctxFor(game, 1, { type: 'play', card: JOKER });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(definition.view(game, 4, {}).revealed).toEqual([1]);
        expect(definition.view(game, 0, {}).partner).toBe(null);
    });

    it('人間が決めるまで CPU が進め、全員 CPU なら最後まで進む', () => {
        const game = create();
        let steps = 0;
        while (definition.cpu.needsStep(game) && steps++ < 30000) definition.cpu.step(game);
        expect(game.isOver() || game.actors().every(seat => !game.players[seat].isCPU)).toBe(true);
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
        it('既定は、3ラウンド・関係を公開しない・ふつう', () => {
            expect(definition.settings.defaults()).toEqual({ rounds: '3', open: 'off', level: 'normal' });
            const game = create();
            expect(game.options.rounds).toBe(3);
            expect(game.options.rules).toEqual({ open: false });
        });

        it('選んだ設定で始まり、古い強さの名前は読み替える', () => {
            const game = create({ rounds: '6', open: 'on', level: 'expert' });
            expect(game.options.rounds).toBe(6);
            expect(game.options.rules.open).toBe(true);
            expect(game.options.cpuLevel).toBe('strong');
        });

        it('正しくない設定は断る', () => {
            expect(() => definition.settings.validate({ rounds: '4' }, {})).toThrow();
            expect(() => definition.settings.validate({ open: 'maybe' }, {})).toThrow();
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

    it('終局のあとも、結果の窓が読む roundEnd が届く', () => {
        const players = Array.from({ length: 5 }, (_, i) => ({ name: `p${i}`, isCPU: true }));
        let value = 7;
        const random = () => (value = value * 16807 % 2147483647) / 2147483647;
        const game = definition.create({ players, settings: definition.settings.defaults(), random, now: 0 });
        for (let i = 0; i < 20000 && !definition.isOver(game); i++) definition.cpu.step(game, { random, now: i });
        expect(definition.isOver(game)).toBe(true);
        const events = definition.view(game, 0, { since: game.logTotal }).events;
        expect(events.some(event => event.type === 'roundEnd')).toBe(true);
    });
});
