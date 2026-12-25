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
    const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }], settings, random: createRandom(5) });

    it('2〜4人。部屋の設定：CPU の強さと回数。古い強さの名前は読み替え、知らない回数は断る', () => {
        expect([definition.minPlayers, definition.maxPlayers]).toEqual([2, 4]);
        expect(definition.settings.defaults()).toEqual({ level: 'normal', rounds: 3 });
        expect(definition.settings.validate({ level: 'hard', rounds: 5 }, definition.settings.defaults())).toEqual({ level: 'strong', rounds: 5 });
        expect(definition.settings.validate({ level: 'x' }, definition.settings.defaults())).toEqual({ level: 'normal', rounds: 3 });
        expect(() => definition.settings.validate({ rounds: 4 }, definition.settings.defaults())).toThrow();
        const game = create({ level: 'strong', rounds: 1 });
        expect(game.options.rounds).toBe(1);
        expect(game.options.cpuLevel).toBe('strong');
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const move = game.movesFor(game.turn)[0];
        const ctx = ctxFor(game, game.turn, move ? { ...move, extra: 'x'.repeat(100) } : { type: 'end', extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(Object.keys(move ?? { type: 'end' }));
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        const other = (game.turn + 1) % 3;
        [[game.turn, { type: 'place', card: 'XX', slot: 0 }], [game.turn, { type: 'move', from: 0, to: 0 }], [game.turn, { type: 'pass' }], [game.turn, { type: 'play' }],
            [game.turn, null], [other, { type: 'end' }], [game.turn, 'end']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ほかの人の手札・山札・シードは送らない', () => {
        const game = create();
        const text = JSON.stringify(definition.view(game, 0, {}));
        game.players[1].hand.forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        game.deck.forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(text).not.toContain('seed');
        expect(definition.spectatorView(game, {}).hand).toEqual([]);
    });

    it('人間の番まで CPU が進め、全員 CPU なら最後まで進む', () => {
        const game = create({ level: 'easy', rounds: 1 });
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 20000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.result(game).winners.length).toBeGreaterThan(0);
    });

    it('人の番になったら CPU は止まる', () => {
        const game = create();
        game.players[2].isCPU = true;
        // 人（席0）の番を終えると、人（席1）の番になる。席1も終えると、CPU（席2）が進めて、席0に戻って止まる
        definition.actions.command(ctxFor(game, 0, { type: 'end' }));
        definition.actions.command(ctxFor(game, 1, { type: 'end' }));
        let steps = 0;
        while (definition.cpu.needsStep(game) && steps++ < 200) definition.cpu.step(game);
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
