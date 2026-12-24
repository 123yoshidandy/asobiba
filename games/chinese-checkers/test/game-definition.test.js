import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { snapshot, at } from './helpers.js';
import { CORNERS } from '../public/js/rules.js';

const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};
const names = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i}` }));
const create = (n = 2, firstSeat = 0) => definition.create({ players: names(n), settings: {}, random: createRandom(5), firstSeat });

describe('オンライン対戦のゲームの定義', () => {
    it('2〜6人。操作を受け付け、記録から同じ状態を再現できる（余計な項目は記録しない）', () => {
        expect([definition.minPlayers, definition.maxPlayers]).toEqual([2, 6]);
        const game = create(2);
        const path = game.moves()[0].path;
        const ctx = ctxFor(game, 0, { type: 'move', path, extra: 'x' });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands[0].command).toEqual({ type: 'move', path });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create(3);
        const before = snapshot(game);
        [{ type: 'pass' }, { type: 'undo' }, null, 'move', { type: 'move', path: [0] }, { type: 'move', path: 'x' }, { type: 'move', path: [at(8, 12), at(8, 14)] }, { type: 'swap' }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        const other = ctxFor(game, 1, { type: 'move', path: game.moves(1)[0].path });
        definition.actions.command(other);
        expect(other.rejected).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('始められる人数は 2・3・4・6（5人と、人数の足りない部屋は断る）。出た人は数えない', () => {
        const lobby = (n, left = 0) => ({ players: [...Array(n).fill({}), ...Array(left).fill({ left: true })] });
        [2, 3, 4, 6].forEach(n => expect(definition.canStart(lobby(n))).toBe(null));
        [1, 5].forEach(n => expect(definition.canStart(lobby(n))).toBeTruthy());
        expect(definition.canStart(lobby(4, 1))).toBe(null);
    });

    it('新しい部屋は、居座りの勝ちの設定が入る', () => {
        expect(create().options.blockedWin).toBe(true);
    });

    it('最初に動く席は firstSeat。部屋の CPU はふつう', () => {
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B', isCPU: true }, { name: 'C' }], settings: {}, firstSeat: 2 });
        expect(game.current).toBe(2);
        expect(game.players[1].cpuLevel).toBe('normal');
        expect(game.players[0].cpuLevel).toBe(null);
    });

    it('CPU の番を最後まで進められる（2・3・4・6人）', () => {
        for (const n of [2, 3, 4, 6]) {
            const game = create(n);
            game.players.forEach(p => { p.isCPU = true; p.cpuLevel = 'normal'; });
            let steps = 0;
            while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 1500) definition.cpu.step(game);
            expect(definition.isOver(game), `${n}人`).toBe(true);
            expect(definition.view(game, 0, { since: 0 }).winner).toBe(game.winner);
        }
    }, 120000);

    it('対戦中に部屋を出た人の席は CPU が続ける。切断は待つ', () => {
        const game = create(3);
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        expect(definition.cpu.needsStep(game)).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
        // CPU に替わっても、記録の再現はずれない
        definition.cpu.step(game);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });
});

describe('ビュー', () => {
    it('盤は公開。自分の番かどうかが分かり、観戦者のビューは誰の番でもない。ビューを書き換えてもゲームは変わらない', () => {
        const game = create(2);
        const view = definition.view(game, 0, { since: 0 });
        expect(view.board).toEqual([...game.board]);
        expect(view.myTurn).toBe(true);
        expect(definition.view(game, 1, { since: 0 }).myTurn).toBe(false);
        expect(definition.spectatorView(game).myTurn).toBe(false);
        view.board[CORNERS[0][0]] = 0;
        expect(game.board[CORNERS[0][0]]).toBe(1);
        expect(createGameView(game, 1).orient).toBe(1);
    });
});
