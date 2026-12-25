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
    const send = (game, seat, command) => {
        const ctx = ctxFor(game, seat, command);
        definition.actions.command(ctx);
        return ctx;
    };

    it('設定：CPU の強さ。知らない値は読み替える', () => {
        expect(definition.settings.defaults()).toEqual({ cpuLevel: 'normal' });
        expect(definition.settings.validate({ cpuLevel: 'hard' }, definition.settings.defaults())).toEqual({ cpuLevel: 'strong' });
        expect(definition.settings.validate({ cpuLevel: 'x' }, definition.settings.defaults())).toEqual({ cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ cpuLevel: {} }, definition.settings.defaults())).toThrow();
        expect(create({ cpuLevel: 'strong' }).options.cpuLevel).toBe('strong');
    });

    it('入れ替えは全員が同時にでき、終えたら始まる。操作を受け付け、記録から同じ状態を再現できる', () => {
        const game = create();
        const [hand] = game.players[1].hand;
        const [up] = game.players[1].up;
        // 手番の順に関係なく、どの席からも入れ替えられる
        expect(send(game, 1, { type: 'swap', hand, up, extra: 'x'.repeat(100) }).rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', 'hand', 'up']);
        [0, 1].forEach(seat => expect(send(game, seat, { type: 'ready' }).rejected).toBe(null));
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        expect(game.phase).toBe('play');
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [[0, { type: 'play', cards: ['3S'] }], [0, { type: 'take' }], [0, { type: 'blind', index: 0 }], [0, { type: 'swap', hand: 'ZZ', up: 'YY' }],
            [0, { type: 'proxy' }], [0, null], [1, 'draw']].forEach(([seat, command]) => {
            expect(send(game, seat, command).rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ほかの人の手札・下の札・山札の中身・シードは送らない', () => {
        const game = create();
        const text = JSON.stringify(definition.view(game, 0, {}));
        const open = new Set([...game.players[0].hand, ...game.players.flatMap(p => p.up)]);
        [...game.players.slice(1).flatMap(p => p.hand), ...game.players.flatMap(p => p.down), ...game.drawPile]
            .filter(c => !open.has(c)).forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(text).not.toContain('seed');
        expect(definition.spectatorView(game, {}).hand).toEqual([]);
    });

    it('CPU が、入れ替えと手番の分を進め、全員 CPU なら最後まで進む', () => {
        const game = create();
        let steps = 0;
        while (definition.cpu.needsStep(game) && steps++ < 500) definition.cpu.step(game);
        expect(game.actors().every(seat => !game.players[seat].isCPU)).toBe(true);
        game.players.forEach(p => { p.isCPU = true; });
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 20000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(game.winners).toHaveLength(1);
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
