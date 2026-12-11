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

    it('部屋の設定：CPU の強さとディールの数。古い強さの名前は読み替え、知らないディール数は4回', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', deals: 4 });
        expect(definition.settings.validate({ level: 'hard', deals: 6 }, definition.settings.defaults())).toEqual({ level: 'strong', deals: 6 });
        expect(definition.settings.validate({ level: 'x' }, definition.settings.defaults())).toEqual({ level: 'normal', deals: 4 });
        expect(() => definition.settings.validate({ deals: 10 }, definition.settings.defaults())).toThrow();
        const game = create({ level: 'strong', deals: 2 });
        expect(game.options.deals).toBe(2);
        expect(game.options.cpuLevel).toBe('strong');
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const seat = game.turn;
        const cards = game.players[seat].hand.slice(0, 2);
        const ctx = ctxFor(game, seat, { type: 'exchange', cards, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', 'cards']);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        const other = 1 - game.turn;
        [[game.turn, { type: 'play', card: game.players[game.turn].hand[0] }], [game.turn, { type: 'skip' }], [game.turn, { type: 'proxy' }], [game.turn, null],
            [other, { type: 'exchange', cards: [] }], [game.turn, 'play'], [game.turn, { type: 'exchange', cards: [] }]].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('相手の手札と山札の中身は送らない', () => {
        const game = create();
        const view = definition.view(game, 0, {});
        const text = JSON.stringify(view);
        const hidden = [...game.players[1].hand, ...game.stock];
        expect(hidden.length).toBe(20);
        hidden.forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(text).not.toContain('"stock"');
        expect(view.players[1].count).toBe(12);
        expect(definition.spectatorView(game, {}).hand).toEqual([]);
    });

    it('人間が決めるまで CPU が進め、全員 CPU なら最後まで進む', () => {
        const game = create({ level: 'easy', deals: 2 });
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
