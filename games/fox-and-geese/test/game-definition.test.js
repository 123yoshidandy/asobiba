import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { snapshot, newGame, sq } from './helpers.js';

const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = (settings, firstSeat) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings, firstSeat, random: createRandom(5) });
    const fox = [sq([3, 3]), sq([2, 3])];

    it('2人用で、操作を受け付け、記録から同じ状態を再現できる（余計な項目は記録しない）', () => {
        expect([definition.minPlayers, definition.maxPlayers]).toEqual([2, 2]);
        const game = create();
        const ctx = ctxFor(game, 0, { type: 'move', path: fox, extra: 'x' });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands[0].command).toEqual({ type: 'move', path: fox });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [{ type: 'pass' }, { type: 'undo' }, null, 'move', { type: 'move', path: [99, 1] }, { type: 'move', path: ['3', '14'] }, { type: 'place', sq: 3 }, { type: 'move', path: [sq([3, 3]), sq([3, 5])] }, { type: 'move', path: [sq([3, 3])] }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected, JSON.stringify(command)).toBeTruthy();
        });
        // 相手の番
        const other = ctxFor(game, 1, { type: 'move', path: [sq([4, 3]), sq([3, 3])] });
        definition.actions.command(other);
        expect(other.rejected).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('ロビーの設定：既定は 十字の盤・15羽。知らない値は直前の値のまま', () => {
        const { settings } = definition;
        expect(settings.defaults()).toEqual({ variant: 'ortho', geese: '15', level: 'normal', clock: 'none' });
        expect(settings.validate({ variant: 'diag', geese: 13 }, settings.defaults())).toEqual({ variant: 'diag', geese: '13', level: 'normal', clock: 'none' });
        expect(settings.validate({ variant: 'x', geese: '9' }, { variant: 'diag', geese: '17' })).toEqual({ variant: 'diag', geese: '17', level: 'normal', clock: 'none' });
        expect(settings.validate({}, { variant: 'ortho', geese: '15' })).toEqual({ variant: 'ortho', geese: '15', level: 'normal', clock: 'none' });
        const game = create({ variant: 'diag', geese: '17' });
        expect([game.variant, game.geeseLeft()]).toEqual(['diag', 17]);
        definition.actions.command(ctxFor(game, 0, { type: 'move', path: fox }));
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('先手（きつね）の席は firstSeat で決まる', () => {
        expect(create({}, 1).foxSeat).toBe(1);
        expect(create({}, 1).current).toBe(1);
        expect(create({}).foxSeat).toBe(0);
    });

    it('CPU の番を最後まで進められる（どの盤・がちょうの数でも）', () => {
        for (const settings of [{ variant: 'ortho', geese: '13' }, { variant: 'diag', geese: '17' }]) {
            const game = create(settings);
            game.players.forEach(p => { p.isCPU = true; p.cpuLevel = 'easy'; });
            let steps = 0;
            while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 1000) definition.cpu.step(game);
            expect(definition.isOver(game)).toBe(true);
            expect(definition.view(game, 1, { since: 0 }).winner).toBe(game.winner);
        }
    });

    it('対戦中に部屋を出た人の席は CPU が続ける。切断は待つ', () => {
        const game = create();
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        expect(definition.cpu.needsStep(game)).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
    });
});

describe('ビュー', () => {
    it('盤と駒の数は公開。動かせる手が入り、自分の番かどうかが分かる', () => {
        const game = newGame([false, false]);
        const view = createGameView(game, 0);
        expect(view.board).toEqual(game.board);
        expect([view.left, view.captured]).toEqual([15, 0]);
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 1).myTurn).toBe(false);
        expect(definition.spectatorView(game).myTurn).toBe(false);
    });
});
