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
        players: [{ name: 'A' }, { name: 'B' }], settings, random: createRandom(5)
    });

    it('設定：CPU の強さ。知らない値は読み替える', () => {
        expect(definition.settings.defaults()).toEqual({ cpuLevel: 'normal' });
        expect(definition.settings.validate({ cpuLevel: 'hard' }, definition.settings.defaults())).toEqual({ cpuLevel: 'strong' });
        expect(definition.settings.validate({ cpuLevel: 'x' }, definition.settings.defaults())).toEqual({ cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ cpuLevel: {} }, definition.settings.defaults())).toThrow();
        expect(create({ cpuLevel: 'strong' }).options.cpuLevel).toBe('strong');
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const seat = game.turn;
        const move = game.playable(seat)[0];
        const command = move ? { type: 'play', ...move, extra: 'x'.repeat(100) } : { type: 'pass', extra: 'x' };
        const ctx = ctxFor(game, seat, command);
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(move ? ['type', 'col', 'pile'] : ['type']);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [[1 - game.turn, { type: 'pass' }], [game.turn, { type: 'play', col: 9, pile: 0 }], [game.turn, { type: 'endTurn' }],
            [0, { type: 'proxy' }], [0, null], [1, 'pass']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('列の下の札・山札の中身・シードは送らない', () => {
        const game = create();
        const text = JSON.stringify(definition.view(game, 0, {}));
        const open = new Set([...game.players.flatMap(p => p.cols.map(c => c.at(-1))), ...game.centers.flat()]);
        game.players.flatMap(p => [...p.cols.flatMap(c => c.slice(0, -1)), ...p.draw]).filter(c => !open.has(c))
            .forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(text).not.toContain('seed');
        expect(definition.spectatorView(game, {}).you).toBe(null);
    });

    it('人の番まで CPU が進め、全員 CPU なら最後まで進む', () => {
        const game = create();
        game.players[1].isCPU = true;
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
