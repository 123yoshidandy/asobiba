import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { runCpuStep, cpuActors } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { suggest } from '../public/js/cpu-player.js';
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
        players: [{ name: 'A' }, { name: 'B', isCPU: true }], settings, random: createRandom(5)
    });

    it('設定の既定と検証：知らない値は断り、古い強さの名前は読み替える', () => {
        const defaults = definition.settings.defaults();
        expect(defaults).toEqual({ leave: 'lose', target: '121', level: 'normal', muggins: 'off' });
        expect(definition.settings.validate({ level: 'hard', extra: 1 }, defaults)).toEqual({ leave: 'lose', target: '121', level: 'strong', muggins: 'off' });
        expect(() => definition.settings.validate({ target: '70' }, defaults)).toThrow();
        expect(() => definition.settings.validate({ level: 3 }, defaults)).toThrow();
        const game = create({ ...defaults, target: '61', level: 'strong' });
        expect(game.options).toMatchObject({ target: 61, cpuLevel: 'strong' });
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const command = suggest(game, 0);
        expect(command.type).toBe('crib');
        const ctx = ctxFor(game, 0, { ...command, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual(command);
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        const restored = definition.restore(saved);
        expect(snapshot(restored)).toBe(snapshot(game));
        expect(restored.options.cpuLevel).toBe('normal');
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        const card = game.players[0].hand[0];
        [[0, { type: 'play', card }], [0, { type: 'next' }], [0, { type: 'crib', cards: [card] }], [0, { type: 'crib', cards: ['XX', card] }],
            [1, { type: 'crib', cards: game.players[0].hand.slice(0, 2) }], [0, { type: 'proxy' }], [0, null], [1, 'crib']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ほかの人の手札・クリブの札・山札の中身・シードは送らない', () => {
        const game = create();
        const view = definition.view(game, 0, {});
        expect(view.hand).toEqual(game.players[0].hand);
        expect(JSON.stringify(view.events).includes('"hands"')).toBe(false);
        // 相手がクリブに出した札は、イベントにも状態にも入らない
        game.applyCommand(1, { type: 'crib', cards: game.players[1].hand.slice(0, 2) });
        const given = game.players[1].hand;
        const after = definition.view(game, 0, {});
        expect(after.events.filter(e => e.type === 'crib').every(e => !('cards' in e))).toBe(true);
        expect(after.myCrib).toEqual([]);
        expect(after.cribCount).toBe(2);
        const own = definition.view(game, 1, {});
        expect(own.myCrib.length).toBe(2);
        expect(given.length).toBe(4);
        const spectator = definition.spectatorView(game, {});
        expect(spectator.hand).toEqual([]);
        expect(JSON.stringify(view)).not.toContain('"deck"');
        expect(JSON.stringify(view)).not.toMatch(/seed/i);
    });

    it('人間の番まで CPU が進め、全員 CPU なら最後まで進む', () => {
        const game = create();
        const command = suggest(game, 0);
        game.applyCommand(0, command);
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        expect(game.players[game.waiting()[0]].isCPU).toBe(false);
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 20000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.result(game)).toEqual({ winners: game.winners });
    });

    it('数え合わせのあとに席が CPU に替わっても、記録を再現できる（「次へ」はどちらの席の記録でも）', () => {
        // 過去の出来事に添えた局面の、CPU の席かどうかと操作する人は、復元すると今の席で決まるので比べない
        const shown = (game) => {
            const view = definition.view(game, 0);
            const past = (state) => state && { ...state, actors: null, players: state.players.map(p => ({ ...p, isCPU: null })) };
            return { ...view, events: view.events.map(e => ({ ...e, state: past(e.state) })) };
        };
        [0, 1].forEach(leaver => {
            const game = create();
            let shows = 0;
            while (shows < 2) {
                const seat = game.waiting()[0];
                const command = game.phase === 'show' ? (shows++, { type: 'next' }) : suggest(game, seat);
                const ctx = ctxFor(game, seat, command);
                definition.actions.command(ctx);
                expect(ctx.rejected).toBe(null); // 断られると進まず、このくり返しが終わらない
            }
            definition.onPlayerGone(ctxFor(game, null, null), { seat: leaver, reason: 'left' });
            const restored = definition.restore(structuredClone(definition.persist(game)));
            expect(shown(restored)).toEqual(shown(game));
        });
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
        const game = definition.create({ players, settings: definition.settings.defaults(), random: () => 0.3, now: 0 });
        for (let i = 0; i < 200 && game.events.length < 30 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0]);
        const all = definition.view(game, 0, { since: null }).events;
        expect(all.length).toBeGreaterThanOrEqual(30);
        expect(definition.view(game, 0, { since: game.logTotal }).events).toEqual(all.slice(-16));
        expect(definition.spectatorView(game, { since: game.logTotal }).events).toHaveLength(16);
    });
});
