import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { CELLS } from '../public/js/rules.js';
import { snapshot, newGame, sq } from './helpers.js';

const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings, random: createRandom(5) });

    it('2人用で、操作を受け付け、記録から同じ状態を再現できる（余計な項目は記録しない）', () => {
        expect([definition.minPlayers, definition.maxPlayers]).toEqual([2, 2]);
        const game = create();
        const ctx = ctxFor(game, 0, { type: 'place', sq: sq([5, 5]), extra: 'x' });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands[0].command).toEqual({ type: 'place', sq: sq([5, 5]) });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [{ type: 'pass' }, { type: 'undo' }, null, 'place', { type: 'place', sq: CELLS }, { type: 'place', sq: '3' }, { type: 'drop', col: 3 }, { type: 'swap' }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        const other = ctxFor(game, 1, { type: 'place', sq: 2 });
        definition.actions.command(other);
        expect(other.rejected).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('ロビーの設定 swap：既定はなし。on にするとスワップできる。知らない値は直前の値のまま', () => {
        const { settings } = definition;
        expect(settings.defaults()).toEqual({ swap: 'off', blind: 'off', size: '11', shape: 'rhombus', rex: 'off', level: 'normal', clock: 'none' });
        expect(settings.validate({ swap: 'on' }, settings.defaults())).toEqual({ swap: 'on', blind: 'off', size: '11', shape: 'rhombus', rex: 'off', level: 'normal', clock: 'none' });
        expect(settings.validate({ swap: 'x' }, { swap: 'on' })).toEqual({ swap: 'on', blind: 'off', size: '11', shape: 'rhombus', rex: 'off', level: 'normal', clock: 'none' });
        expect(settings.validate({}, { swap: 'off' })).toEqual({ swap: 'off', blind: 'off', size: '11', shape: 'rhombus', rex: 'off', level: 'normal', clock: 'none' });
        expect(create({ swap: 'off' }).canSwap()).toBe(false);
        const game = create({ swap: 'on' });
        expect(game.options.swap).toBe(true);
        definition.actions.command(ctxFor(game, game.current, { type: 'place', sq: sq([5, 5]) }));
        const ctx = ctxFor(game, game.current, { type: 'swap' });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.swapped).toBe(true);
        // 記録から再現してもスワップは残る
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('CPU の番を最後まで進められる（スワップありでも）', () => {
        for (const swap of ['off', 'on']) {
            const game = create({ swap });
            game.players.forEach(p => { p.isCPU = true; p.cpuLevel = 'normal'; });
            let steps = 0;
            while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 200) definition.cpu.step(game);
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
    it('盤と石の数は公開。置けるマスが入り、自分の番かどうかが分かる', () => {
        const game = newGame([false, false]);
        const view = createGameView(game, 0);
        expect(view.board).toEqual(game.board);
        expect(view.counts).toEqual({ red: 0, blue: 0, empty: CELLS });
        expect(view.moves.length).toBe(CELLS);
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 1).myTurn).toBe(false);
        expect(definition.spectatorView(game).myTurn).toBe(false);
        // ビューを書き換えても、ゲームの盤は変わらない
        view.board[0] = 1;
        expect(game.board[0]).toBe(0);
    });
});
