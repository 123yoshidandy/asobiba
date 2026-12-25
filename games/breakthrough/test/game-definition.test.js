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

    it('2人用で、操作を受け付け、記録から同じ状態を再現できる（余計な項目は記録しない）', () => {
        expect([definition.minPlayers, definition.maxPlayers]).toEqual([2, 2]);
        const game = create();
        const ctx = ctxFor(game, 0, { type: 'move', from: sq([6, 3]), to: sq([5, 3]), extra: 'x' });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands[0].command).toEqual({ type: 'move', from: sq([6, 3]), to: sq([5, 3]) });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [{ type: 'pass' }, { type: 'undo' }, null, 'move', { type: 'move', from: 99, to: 1 }, { type: 'move', from: '48', to: '40' }, { type: 'place', sq: 3 }, { type: 'move', from: sq([6, 3]), to: sq([4, 3]) }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected, JSON.stringify(command)).toBeTruthy();
        });
        // 相手の番
        const other = ctxFor(game, 1, { type: 'move', from: sq([1, 3]), to: sq([2, 3]) });
        definition.actions.command(other);
        expect(other.rejected).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('ロビーの設定 size：既定は 8。6 にすると6×6。知らない値は直前の値のまま', () => {
        const { settings } = definition;
        expect(settings.defaults()).toEqual({ size: '8', move: 'pawn', swap: 'off', level: 'normal', clock: 'none' });
        expect(settings.validate({ size: '6' }, settings.defaults())).toEqual({ size: '6', move: 'pawn', swap: 'off', level: 'normal', clock: 'none' });
        expect(settings.validate({ size: 6 }, settings.defaults())).toEqual({ size: '6', move: 'pawn', swap: 'off', level: 'normal', clock: 'none' });
        expect(settings.validate({ size: '7' }, { size: '6' })).toEqual({ size: '6', move: 'pawn', swap: 'off', level: 'normal', clock: 'none' });
        expect(settings.validate({}, { size: '8' })).toEqual({ size: '8', move: 'pawn', swap: 'off', level: 'normal', clock: 'none' });
        expect(create({ size: '8' }).size).toBe(8);
        const game = create({ size: '6' });
        expect(game.size).toBe(6);
        expect(game.board).toHaveLength(36);
        // 記録から再現しても盤の大きさは残る
        definition.actions.command(ctxFor(game, 0, { type: 'move', from: sq([4, 3], 6), to: sq([3, 3], 6) }));
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('先手（橙）の席は firstSeat で決まる', () => {
        expect(create({}, 1).orangeSeat).toBe(1);
        expect(create({}, 1).current).toBe(1);
        expect(create({}).orangeSeat).toBe(0);
    });

    it('CPU の番を最後まで進められる（6×6・8×8）', () => {
        for (const size of ['6', '8']) {
            const game = create({ size });
            game.players.forEach(p => { p.isCPU = true; p.cpuLevel = 'easy'; });
            let steps = 0;
            while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 400) definition.cpu.step(game);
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
        expect(view.counts).toEqual({ orange: 16, violet: 16 });
        expect(view.moves.length).toBeGreaterThan(0);
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 1).myTurn).toBe(false);
        expect(definition.spectatorView(game).myTurn).toBe(false);
        view.board[0] = 0;
        expect(game.board[0]).not.toBe(0);
    });
});
