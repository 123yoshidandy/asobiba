import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { FLEET } from '../public/js/rules.js';

const snapshot = (game) => JSON.stringify({ state: game.state, commands: game.commands });
const ROWS = FLEET.map((_, i) => ({ x: 0, y: i, o: 'h' }));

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
    // CPU が操作できるうちは進める（CPU の配置を済ませる）
    const toHuman = (game) => {
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
    };

    it('2人で始める。CPU で埋められる', () => {
        expect(definition.minPlayers).toBe(2);
        expect(definition.maxPlayers).toBe(2);
        expect(definition.allowCpu).toBe(true);
    });

    it('配置と撃つ操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const place = ctxFor(game, 0, { type: 'place', ships: ROWS, extra: 'x'.repeat(100) });
        definition.actions.command(place);
        expect(place.rejected).toBe(null);
        toHuman(game);
        expect(game.phase).toBe('battle');
        const seat = game.current === 0 ? 0 : (toHuman(game), 0);
        const fire = ctxFor(game, seat, { type: 'fire', x: 3, y: 3, extra: 'y' });
        definition.actions.command(fire);
        expect(fire.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual({ type: 'fire', x: 3, y: 3 });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        const restored = definition.restore(saved);
        expect(snapshot(restored)).toBe(snapshot(game));
        expect(restored.level).toBe('normal');
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        toHuman(game);
        const before = snapshot(game);
        [{ type: 'fire', x: 0, y: 0 }, { type: 'proxy' }, null, 'place', { type: 'place', ships: [] }, { type: 'place', ships: ROWS.slice(1) }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('部屋の設定：CPU の強さと「命中したらもう一度撃つ」', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', chain: false, salvo: false, mobile: false });
        // salvo のない古い部屋の設定は、しない
        expect(definition.settings.validate({ level: 'easy' }, { level: 'normal', chain: false })).toEqual({ level: 'easy', chain: false, salvo: false, mobile: false });
        expect(definition.settings.validate({ chain: true }, { level: 'strong', chain: false })).toEqual({ level: 'strong', chain: true, salvo: false, mobile: false });
        expect(definition.settings.validate({ salvo: true }, { level: 'strong', chain: false }).salvo).toBe(true);
        // 旧い id は読み替える。型の違う値は今の設定のまま
        expect(definition.settings.validate({ level: 'hard' }, { level: 'normal', chain: false }).level).toBe('strong');
        expect(definition.settings.validate({ level: 5, chain: 'yes' }, { level: 'easy', chain: true })).toEqual({ level: 'easy', chain: true, salvo: false, mobile: false });
        const game = create({ level: 'strong', chain: true });
        expect(game.level).toBe('strong');
        expect(game.options.chain).toBe(true);
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).options.chain).toBe(true);
    });

    it('全員 CPU なら、配置から終局まで CPU が進める', () => {
        const game = create({ level: 'easy' });
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 400) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(steps).toBeGreaterThan(10);
        expect(definition.view(game, 0, {}).over).toBe(true);
    });

    it('ビューには、相手の艦の位置（終わるまで）もシードも入らない', () => {
        const game = create();
        toHuman(game);
        definition.actions.command(ctxFor(game, 0, { type: 'place', ships: ROWS }));
        toHuman(game);
        const view = definition.view(game, 0, {});
        expect(view.theirs.fleet).toBe(null);
        expect(JSON.stringify(view)).not.toContain('seed');
        expect(JSON.stringify([view.theirs, view.events, view.players])).not.toMatch(/"o":"[hv]"/);
        // 観戦者にも、まだ沈んでいない艦の位置は見せない
        const watched = JSON.stringify(definition.spectatorView(game, {}));
        expect(watched).not.toContain('seed');
        expect(watched).not.toMatch(/"o":"[hv]"/);
    });

    it('対戦中に部屋を出た人の席は CPU が続ける（配置の途中でも）', () => {
        const game = create();
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        // 席0が CPU になり、席1も CPU なので、配置から終局まで進む
        toHuman(game);
        expect(definition.isOver(game)).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
    });
});

describe('観戦', () => {
    it('観戦者のビューには、終局まで艦の位置が入らない（沈んだ艦と撃たれた結果だけ）', () => {
        const players = [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }];
        const g = definition.create({ players, random: () => 0.3, settings: definition.settings.defaults() });
        for (let i = 0; i < 1000 && !g.isOver(); i++) {
            const view = definition.spectatorView(g);
            expect(view.mine).toBeNull();
            expect(view.theirs).toBeNull();
            view.seas.forEach((sea, seat) => {
                expect(sea.fleet).toBeNull();
                expect(sea.sunk.every(ship => g.state.hits[seat][ship.index] >= ship.len)).toBe(true);
            });
            expect(JSON.stringify(view)).not.toContain('seed');
            definition.cpu.step(g);
        }
        const view = definition.spectatorView(g);
        expect(view.winner).toBe(g.winner);
        expect(view.seas.every(sea => sea.fleet.length === 5)).toBe(true);
    });
});
