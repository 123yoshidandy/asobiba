import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { snapshot, sq } from './helpers.js';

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
        const ctx = ctxFor(game, 0, { type: 'remove', sq: sq([2, 2]), extra: 'x' });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands[0].command).toEqual({ type: 'remove', sq: sq([2, 2]) });
        definition.actions.command(ctxFor(game, 1, { type: 'remove', sq: sq([2, 3]) }));
        const move = definition.view(game, 0).moves[0];
        const ctx2 = ctxFor(game, 0, { type: 'move', from: move.from, to: move.to, extra: 1 });
        definition.actions.command(ctx2);
        expect(ctx2.rejected).toBe(null);
        expect(game.commands[2].command).toEqual({ type: 'move', from: move.from, to: move.to });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [{ type: 'pass' }, { type: 'undo' }, null, 'remove', { type: 'remove', sq: 99 }, { type: 'remove', sq: '14' }, { type: 'remove', sq: 1 }, { type: 'move', from: 0, to: 2 }, { type: 'place', sq: 3 }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected, JSON.stringify(command)).toBeTruthy();
        });
        // 相手の番
        const other = ctxFor(game, 1, { type: 'remove', sq: 0 });
        definition.actions.command(other);
        expect(other.rejected).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('ロビーの設定 size：既定は 6。8 にすると 8×8。知らない値は直前の値のまま', () => {
        const { settings } = definition;
        expect(settings.defaults()).toEqual({ size: '6', level: 'normal', clock: 'none' });
        expect(settings.validate({ size: '8' }, settings.defaults())).toEqual({ size: '8', level: 'normal', clock: 'none' });
        expect(settings.validate({ size: 8 }, settings.defaults())).toEqual({ size: '8', level: 'normal', clock: 'none' });
        expect(settings.validate({ size: '7' }, { size: '8' })).toEqual({ size: '8', level: 'normal', clock: 'none' });
        expect(settings.validate({}, { size: '8' })).toEqual({ size: '8', level: 'normal', clock: 'none' });
        expect(create({ size: '8' }).n).toBe(8);
        expect(create({ size: 'x' }).n).toBe(6);
    });

    it('先手（黒）の席は create の firstSeat で決まる', () => {
        expect(create({}, 1).firstSeat).toBe(1);
        expect(create({}, 1).current).toBe(1);
        expect(create({}).firstSeat).toBe(0);
    });

    it('CPU の番を最後まで進められる（6×6・8×8）', () => {
        for (const size of ['6', '8']) {
            const game = create({ size });
            game.players.forEach(p => { p.isCPU = true; p.cpuLevel = 'easy'; });
            let steps = 0;
            while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 800) definition.cpu.step(game);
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
    it('盤と石の数は公開。取り除ける石か動かせる手が入り、自分の番かどうかが分かる', () => {
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings: {}, firstSeat: 0 });
        const view = createGameView(game, 0);
        expect(view.board).toEqual(game.board);
        expect(view.pieces).toEqual([18, 18]);
        expect(view.removable.length).toBe(4);
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 1).myTurn).toBe(false);
        expect(definition.spectatorView(game).myTurn).toBe(false);
        view.board[3] = 5;
        expect(game.board[3]).not.toBe(5);
    });
});
