import { describe, it, expect } from 'vitest';
import { cpuTakesOver } from '../server/cpu-takes-over.js';
import { createTestServer } from '../server/testing.js';
import turnGame from '../examples/turn-game.js';

// ctx のまねごと。ignore() が呼ばれたかを数える
function call(hook, game, info) {
    const ctx = { game, ignored: 0, ignore() { this.ignored++; return 'ignored'; } };
    const result = hook(ctx, info);
    return { ctx, result };
}
const players = () => [{ isCPU: false }, { isCPU: false }];

describe('cpuTakesOver', () => {
    it('標準形：抜けた（left）席を CPU にする（isOver() が関数）', () => {
        const game = { isOver: () => false, players: players() };
        const { ctx } = call(cpuTakesOver(), game, { seat: 1, reason: 'left' });
        expect(game.players[1].isCPU).toBe(true);
        expect(game.players[0].isCPU).toBe(false);
        expect(ctx.ignored).toBe(0);
    });

    it('isOver がプロパティでも同じ', () => {
        const game = { isOver: false, players: players() };
        call(cpuTakesOver(), game, { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
    });

    it('終局後は無視する（関数・プロパティの両方）', () => {
        for (const isOver of [() => true, true]) {
            const game = { isOver, players: players() };
            const { ctx, result } = call(cpuTakesOver(), game, { seat: 0, reason: 'left' });
            expect(result).toBe('ignored');
            expect(ctx.ignored).toBe(1);
            expect(game.players[0].isCPU).toBe(false);
        }
    });

    it("'left' 以外（切断）は無視する", () => {
        const game = { isOver: () => false, players: players() };
        const { ctx } = call(cpuTakesOver(), game, { seat: 0, reason: 'disconnected' });
        expect(ctx.ignored).toBe(1);
        expect(game.players[0].isCPU).toBe(false);
    });

    it('takeover: true（切断席の CPU 切替）でも同じように動く', () => {
        const game = { isOver: () => false, players: players() };
        const { ctx } = call(cpuTakesOver(), game, { seat: 1, reason: 'left', takeover: true });
        expect(game.players[1].isCPU).toBe(true);
        expect(ctx.ignored).toBe(0);
    });

    it('isOver に関数・文字列を渡せる', () => {
        const over = { phase: 'over', players: players() };
        const hook = cpuTakesOver({ isOver: (g) => g.phase === 'over' });
        expect(call(hook, over, { seat: 0, reason: 'left' }).ctx.ignored).toBe(1);
        const playing = { phase: 'play', done: () => false, players: players() };
        call(cpuTakesOver({ isOver: 'done' }), playing, { seat: 0, reason: 'left' });
        expect(playing.players[0].isCPU).toBe(true);
    });

    it('cpuLevel は文字列でも関数でも指定でき、省略すると触らない', () => {
        const a = { isOver: () => false, players: players() };
        call(cpuTakesOver({ cpuLevel: 'normal' }), a, { seat: 0, reason: 'left' });
        expect(a.players[0].cpuLevel).toBe('normal');
        const b = { isOver: () => false, options: { level: 'hard' }, players: players() };
        call(cpuTakesOver({ cpuLevel: (g, seat) => `${g.options.level}-${seat}` }), b, { seat: 1, reason: 'left' });
        expect(b.players[1].cpuLevel).toBe('hard-1');
        const c = { isOver: () => false, players: players() };
        call(cpuTakesOver(), c, { seat: 0, reason: 'left' });
        expect('cpuLevel' in c.players[0]).toBe(false);
    });

    it('onLeave：自分で出たときだけ呼ばれ、true なら CPU は引き継がない', () => {
        const calls = [];
        const hook = (done) => cpuTakesOver({ onLeave: (g, seat) => { calls.push(seat); return done; } });
        const resigned = { isOver: false, players: players() };
        const { ctx } = call(hook(true), resigned, { seat: 1, reason: 'left' });
        expect([calls, resigned.players[1].isCPU, ctx.ignored]).toEqual([[1], false, 0]);
        const passed = { isOver: false, players: players() };
        call(hook(false), passed, { seat: 0, reason: 'left' });
        expect([calls, passed.players[0].isCPU]).toEqual([[1, 0], true]);
        // 切断・切断した席の CPU 切替・終局後では呼ばれない
        const waiting = { isOver: false, players: players() };
        call(hook(true), waiting, { seat: 0, reason: 'disconnected' });
        expect(waiting.players[0].isCPU).toBe(false);
        call(hook(true), waiting, { seat: 0, reason: 'left', takeover: true });
        expect(waiting.players[0].isCPU).toBe(true);
        call(hook(true), { isOver: true, players: players() }, { seat: 0, reason: 'left' });
        expect(calls).toEqual([1, 0]);
    });

    it('部屋の処理から呼ばれる：切断では何もせず、takeoverSeat（reason: left・takeover: true）で席が CPU になる', async () => {
        const seen = [];
        const hook = cpuTakesOver();
        const def = {
            ...turnGame,
            onPlayerGone(ctx, info) {
                const result = hook(ctx, info);
                seen.push({ ...info, isCPU: ctx.game.players[info.seat].isCPU });
                return result;
            }
        };
        const server = createTestServer(def);
        const [a, , c] = await server.createRoom(['A', 'B', 'C']);
        await a.send('start');
        await c.disconnect();
        expect(seen).toEqual([{ seat: 2, reason: 'disconnected', isCPU: false }]);
        server.clock.now += 30_000;
        await a.send('takeoverSeat', { seat: 2 });
        expect(seen.at(-1)).toEqual({ seat: 2, reason: 'left', takeover: true, isCPU: true });
    });
});
