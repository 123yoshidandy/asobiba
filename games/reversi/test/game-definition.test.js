import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { sqOf } from '../public/js/rules.js';
import { snapshot, newGame } from './helpers.js';

const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = () => definition.create({ players: [{ name: 'A' }, { name: 'B' }], random: createRandom(5) });

    it('2人用で、操作を受け付け、記録から同じ状態を再現できる（余計な項目は記録しない）', () => {
        expect([definition.minPlayers, definition.maxPlayers]).toEqual([2, 2]);
        const game = create();
        const ctx = ctxFor(game, 0, { type: 'move', sq: sqOf('d3'), extra: 'x' });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands[0].command).toEqual({ type: 'move', sq: sqOf('d3') });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [{ type: 'pass' }, { type: 'undo' }, null, 'move', { type: 'move', sq: 0 }, { type: 'move', sq: 'd3' }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        const other = ctxFor(game, 1, { type: 'move', sq: sqOf('f4') });
        definition.actions.command(other);
        expect(other.rejected).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('CPU の番を最後まで進められる', () => {
        const game = create();
        game.players.forEach(p => { p.isCPU = true; p.cpuLevel = 'normal'; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 100) definition.cpu.step(game);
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
    it('盤と石の数は公開。置けるマスは手番の人の分だけ入り、自分の番かどうかが分かる', () => {
        const game = newGame([false, false]);
        const view = createGameView(game, 0);
        expect(view.board).toEqual(game.board);
        expect(view.counts).toEqual({ black: 2, white: 2, empty: 60 });
        expect(view.moves.length).toBe(4);
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 1).myTurn).toBe(false);
        expect(definition.spectatorView(game).myTurn).toBe(false);
        // ビューを書き換えても、ゲームの盤は変わらない
        view.board[0] = 1;
        expect(game.board[0]).toBe(0);
    });
});

describe('CPU の強さ', () => {
    const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B', isCPU: true }], settings, firstSeat: 0, random: () => 0.5, now: 0 });

    it('強さの設定がない部屋はふつう。ロビーで選んだ強さが CPU に届き、部屋を読み直しても残る', () => {
        expect(definition.settings.defaults().level).toBe('normal');
        expect(create({}).players.map(p => p.cpuLevel)).toEqual([null, 'normal']);
        const chosen = definition.settings.validate({ level: 'strong' }, definition.settings.defaults());
        // ほかの設定は変わらない
        expect(chosen).toEqual({ ...definition.settings.defaults(), level: 'strong' });
        const game = create(chosen);
        expect(game.players.map(p => p.cpuLevel)).toEqual([null, 'strong']);
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).players[1].cpuLevel).toBe('strong');
    });

    it('抜けた席を引き継ぐ CPU にも、部屋の強さが効く（強さのない部屋はふつう）', () => {
        for (const [settings, expected] of [[{ level: 'easy' }, 'easy'], [{}, 'normal']]) {
            const game = create({});
            definition.onPlayerGone({ game, settings, ignore: () => {} }, { seat: 0, reason: 'left' });
            expect(game.players[0]).toMatchObject({ isCPU: true, cpuLevel: expected });
        }
    });

    it('協力では、相手の CPU も引き継ぐ CPU も、ロビーで選んだ強さで打つ', () => {
        const settings = definition.settings.validate({ team: 'coop', level: 'strong' }, definition.settings.defaults());
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings, firstSeat: 0, random: () => 0.5, now: 0 });
        expect(game.players.map(p => p.cpuLevel)).toEqual([null, null, 'strong']);
        definition.onPlayerGone({ game, settings, ignore: () => {} }, { seat: 1, reason: 'left' });
        expect(game.players[1]).toMatchObject({ isCPU: true, cpuLevel: 'strong' });
    });
});
