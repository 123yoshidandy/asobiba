import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { CELLS } from '../public/js/rules.js';
import { snapshot, newGame, cellsOf, setBoard } from './helpers.js';

const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = (firstSeat) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings: {}, firstSeat, random: createRandom(5) });

    it('2人用で、操作を受け付け、記録から同じ状態を再現できる（余計な項目は記録しない）', () => {
        expect([definition.minPlayers, definition.maxPlayers]).toEqual([2, 2]);
        const game = create();
        const ctx = ctxFor(game, 0, { type: 'place', sq: 40, extra: 'x' });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands[0].command).toEqual({ type: 'place', sq: 40 });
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

    it('送り先の小盤以外には、打てない', () => {
        const game = create();
        definition.actions.command(ctxFor(game, 0, { type: 'place', sq: 9 * 4 + 2 }));
        const wrong = ctxFor(game, 1, { type: 'place', sq: 0 });
        definition.actions.command(wrong);
        expect(wrong.rejected).toBeTruthy();
        const right = ctxFor(game, 1, { type: 'place', sq: 9 * 2 + 4 });
        definition.actions.command(right);
        expect(right.rejected).toBe(null);
    });

    it('先手（朱）の席は firstSeat で決まる。CPU の席は ふつう', () => {
        expect(create(1).current).toBe(1);
        expect(create(0).current).toBe(0);
        const game = definition.create({ players: [{ name: 'A' }, { name: 'CPU', isCPU: true }], firstSeat: 0 });
        expect(game.players[1].cpuLevel).toBe('normal');
        expect(game.players[0].cpuLevel).toBe(null);
    });

    it('CPU の番を最後まで進められる', () => {
        const game = create();
        game.players.forEach(p => { p.isCPU = true; p.cpuLevel = 'normal'; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 100) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.view(game, 1, { since: 0 }).winner).toBe(game.winner);
        expect(definition.cpu.progress(game)).toBe(game.commands.length);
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

    it('終わった対戦では、部屋を出ても何も変えない', () => {
        const game = create();
        setBoard(game, cellsOf({ 0: 'XXX......', 4: 'XXX......', 8: 'XX.OO....' }), { current: 0, forced: 8 });
        definition.actions.command(ctxFor(game, 0, { type: 'place', sq: 8 * 9 + 2 }));
        expect(definition.isOver(game)).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'left' });
        expect(ctx.ignored).toBe(true);
        expect(game.players[1].isCPU).toBe(false);
    });
});

describe('ビュー', () => {
    it('盤と持ち主は公開。打てるマスが入り、自分の番かどうかが分かる', () => {
        const game = newGame([false, false]);
        const view = createGameView(game, 0);
        expect(view.cells).toEqual(game.cells);
        expect(view.counts).toEqual({ x: 0, o: 0, empty: CELLS, boards: { x: 0, o: 0, draw: 0, open: 9 } });
        expect(view.moves.length).toBe(CELLS);
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 1).myTurn).toBe(false);
        expect(definition.spectatorView(game).myTurn).toBe(false);
        view.cells[0] = 1;
        expect(game.cells[0]).toBe(0);
    });
});
