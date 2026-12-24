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
    const create = (firstSeat) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings: {}, firstSeat, random: createRandom(5) });

    it('2人用で、操作を受け付け、記録から同じ状態を再現できる（余計な項目は記録しない）', () => {
        expect([definition.minPlayers, definition.maxPlayers]).toEqual([2, 2]);
        const game = create();
        const ctx = ctxFor(game, 0, { type: 'move', from: sq(6, 4), to: sq(5, 4), extra: 'x' });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands[0].command).toEqual({ type: 'move', from: sq(6, 4), to: sq(5, 4) });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [{ type: 'pass' }, { type: 'undo' }, null, 'move', { type: 'move', from: 99, to: 1 }, { type: 'move', from: '60', to: '50' }, { type: 'place', sq: 3 }, { type: 'move', from: sq(6, 4), to: sq(4, 4) }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected, JSON.stringify(command)).toBeTruthy();
        });
        // 相手の番
        const other = ctxFor(game, 1, { type: 'move', from: sq(3, 4), to: sq(4, 4) });
        definition.actions.command(other);
        expect(other.rejected).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('先手（赤）の席は firstSeat で決まる', () => {
        expect(create(1).redSeat).toBe(1);
        expect(create(1).current).toBe(1);
        expect(create().redSeat).toBe(0);
    });

    it('強さの設定がない部屋はふつう。ロビーで選んだ強さが、CPU と引き継ぐ CPU に届く', () => {
        expect(definition.settings.defaults()).toEqual({ variant: 'standard', level: 'normal', clock: 'none' });
        const cpuGame = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B', isCPU: true }], settings, random: createRandom(5) });
        expect(cpuGame({}).players.map(p => p.cpuLevel)).toEqual([null, 'normal']);
        const strong = cpuGame(definition.settings.validate({ level: 'strong' }, definition.settings.defaults()));
        expect(strong.players.map(p => p.cpuLevel)).toEqual([null, 'strong']);
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(strong)))).players[1].cpuLevel).toBe('strong');
        // 抜けた席を引き継ぐ CPU にも、部屋の強さが効く
        definition.onPlayerGone({ ...ctxFor(strong, null, null), settings: { level: 'easy' } }, { seat: 0, reason: 'left' });
        expect(strong.players[0]).toMatchObject({ isCPU: true, cpuLevel: 'easy' });
    });

    it('CPU の番を最後まで進められる（やさしい同士）', () => {
        const game = create();
        game.players.forEach(p => { p.isCPU = true; p.cpuLevel = 'easy'; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 4000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.view(game, 1, { since: 0 }).winner).toBe(game.winner);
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
    it('盤は公開。動かせる手と王手の将が入り、自分の番かどうかが分かる', () => {
        const game = newGame([false, false]);
        const view = createGameView(game, 0);
        expect(view.board).toEqual(game.board);
        expect(view.moves).toHaveLength(44);
        expect(view.checkSq).toBe(-1);
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 1).myTurn).toBe(false);
        expect(definition.spectatorView(game).myTurn).toBe(false);
        view.board[0] = 0;
        expect(game.board[0]).not.toBe(0);
    });
});
