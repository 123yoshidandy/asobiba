import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { snapshot, OLD_RECORD } from './helpers.js';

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
        const m = definition.view(game, 0).moves[0];
        const ctx = ctxFor(game, 0, { type: 'move', path: m.path, extra: 'x' });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands[0].command).toEqual({ type: 'move', path: m.path });
        const m2 = definition.view(game, 1).moves[0];
        definition.actions.command(ctxFor(game, 1, { type: 'move', path: m2.path }));
        expect(game.commands).toHaveLength(2);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('前の版で始めた部屋も読み込めて、続きを指せる', () => {
        const game = definition.restore({ ...definition.persist(create()), commands: OLD_RECORD });
        const ctx = ctxFor(game, 0, { type: 'move', path: definition.view(game, 0).moves[0].path });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(snapshot(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [{ type: 'pass' }, { type: 'undo' }, null, 'move', { type: 'move', path: [99, 1] }, { type: 'move', path: ['17', '12'] }, { type: 'move', path: [17, 3] }, { type: 'move', from: 17, to: 12 }, { type: 'remove', sq: 3 }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected, JSON.stringify(command)).toBeTruthy();
        });
        // 相手の番
        const other = ctxFor(game, 1, { type: 'move', path: definition.view(game, 1).moves[0].path });
        definition.actions.command(other);
        expect(other.rejected).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('強さの設定がない部屋はふつう。ロビーで選んだ強さが、CPU と引き継ぐ CPU に届く', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', clock: 'none' });
        const cpuGame = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B', isCPU: true }], settings, random: createRandom(5) });
        expect(cpuGame({}).players.map(p => p.cpuLevel)).toEqual([null, 'normal']);
        const strong = cpuGame(definition.settings.validate({ level: 'strong' }, definition.settings.defaults()));
        expect(strong.players.map(p => p.cpuLevel)).toEqual([null, 'strong']);
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(strong)))).players[1].cpuLevel).toBe('strong');
        // 抜けた席を引き継ぐ CPU にも、部屋の強さが効く
        definition.onPlayerGone({ ...ctxFor(strong, null, null), settings: { level: 'easy' } }, { seat: 0, reason: 'left' });
        expect(strong.players[0]).toMatchObject({ isCPU: true, cpuLevel: 'easy' });
    });

    it('先手（黒）の席は create の firstSeat で決まる', () => {
        expect(create({}, 1).firstSeat).toBe(1);
        expect(create({}, 1).current).toBe(1);
        expect(create({}).firstSeat).toBe(0);
    });

    it('CPU の番を最後まで進められる', () => {
        for (const seed of [1, 2]) {
            const game = create({}, seed % 2);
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
    it('盤と駒の数は公開。指せる手が入り、自分の番かどうかが分かる', () => {
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings: {}, firstSeat: 0 });
        const view = createGameView(game, 0);
        expect(view.board).toEqual(game.board);
        expect(view.pieces).toEqual([16, 16]);
        expect(view.moves.length).toBe(8);
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 1).myTurn).toBe(false);
        expect(definition.spectatorView(game).myTurn).toBe(false);
        view.board[3] = 5;
        expect(game.board[3]).not.toBe(5);
    });
});
