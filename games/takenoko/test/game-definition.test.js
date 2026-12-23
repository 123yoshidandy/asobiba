import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { suggest } from '../public/js/cpu-player.js';

// netplay-kit が行う流れ（create → 操作 → persist → restore）を、共通部品なしでなぞる
const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};
const snapshot = (game) => JSON.stringify(definition.view(game, 0));

describe('オンライン対戦のゲームの定義', () => {
    const create = () => definition.create({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }], random: createRandom(5) });

    it('操作を受け付け、記録から同じ状態を再現できる', () => {
        const game = create();
        const command = suggest(game, game.current);
        const ctx = ctxFor(game, game.current, { ...command, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual(command); // 余計な項目は記録しない
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [{ type: 'panda', q: 9, r: 9 }, { type: 'proxy' }, null, 'endTurn', { type: 'complete', card: 'nope' }].forEach(command => {
            const ctx = ctxFor(game, game.current, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        const other = ctxFor(game, (game.current + 1) % 3, suggest(game, game.current));
        definition.actions.command(other);
        expect(other.rejected).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('ほかの人の目標は、ビューに入らない', () => {
        const game = create();
        const secret = game.players[1].hand;
        const view = JSON.stringify(definition.view(game, 0));
        secret.forEach(id => expect(view).not.toContain(`"${id}"`));
        expect(JSON.stringify(definition.view(game, 1))).toContain(`"${secret[0]}"`);
        expect(definition.spectatorView(game).you).toBe(null);
    });

    it('ほかの人が触った所は、位置だけがビューに入る', () => {
        const game = create();
        const viewer = (game.current + 1) % 3;
        for (let i = 0; i < 200 && !game.isOver && definition.view(game, viewer).recent.length === 0; i++) {
            game.applyCommand(game.current, suggest(game, game.current));
        }
        const { recent } = definition.view(game, viewer);
        recent.forEach(mark => expect(Object.keys(mark)).toEqual([mark.edge ? 'edge' : 'at']));
        expect(definition.spectatorView(game).recent).toEqual([]);
    });

    it('CPU の番を最後まで進められる', () => {
        const game = create();
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 20000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.view(game, 1).you).toBe(1);
    });

    it('対戦中に部屋を出た人の席は CPU が続ける', () => {
        const game = create();
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        const ctx2 = ctxFor(game, null, null);
        definition.onPlayerGone(ctx2, { seat: 1, reason: 'disconnected' });
        expect(ctx2.ignored).toBe(true);
        expect(game.players[1].isCPU).toBe(false);
    });
});
