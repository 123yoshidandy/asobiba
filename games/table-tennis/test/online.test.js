import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { withFastForward } from 'test-kit/fast-forward.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { step, serverOf, arrivalOf, endX, isBot } from '../public/js/game.js';

// 次に人が打てるところまで写しを進めて、打つ席なら、その早送りつきの打ち返しを返す。長引いたら強打してアウトにする
function suggest(game, seat) {
    if (game.phase !== 'play') return null;
    const g = structuredClone(game);
    for (let i = 0; i < 3000 && g.phase === 'play'; i++) {
        const f = g.flight;
        const actor = g.sub === 'serve' && g.wait <= 0 ? serverOf(g)
            : g.sub === 'rally' && f && !f.fault && f.t >= arrivalOf(f) ? 1 - f.hitter : null;
        if (actor !== null && !isBot(g, actor)) {
            if (actor !== seat) return null;
            const x = f ? Math.max(-100, Math.min(100, Math.round(endX(f) * 100))) : 0;
            return { type: 'swing', advance: g.frame - game.frame, x, aim: 0, power: g.rallies > 4 ? 100 : 40, cut: false, rally: g.rallies };
        }
        step(g);
    }
    return isBot(game, seat) ? null : { type: 'move', x: 0, advance: 600 };
}

testOnline({ definition: withFastForward(definition), suggest, maxMoves: 2000 });

describe('オンライン対戦（卓球）', () => {
    it('ビューにシード・乱数の状態・CPU の考えは入らない', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あか', 'あお']);
        await a.send('start');
        expect(JSON.stringify(a.last('state').view)).not.toMatch(/seed|rng|plan/i);
    });

    it('時刻が進むと、サーバーが球を進め、全員に同じ状態が届く', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あか', 'あお']);
        await a.send('start');
        server.clock.now += 1000;
        await a.send('ping', {});
        await b.send('ping', {});
        const va = a.last('state').view;
        expect(va.frame).toBeGreaterThanOrEqual(59);
        expect(b.last('state').view.frame).toBe(va.frame);
    });

    it('遅れて届いた打ち返しは、端末が見ていた刻みで間合いを測る', async () => {
        const server = createTestServer(definition);
        const clients = await server.createRoom(['あか', 'あお']);
        await clients[0].send('start');
        const first = clients[0].last('state').view.first;
        server.clock.now += 1000;
        await clients[first].send('command', { command: { type: 'swing', x: 0, aim: 0, power: 40, cut: false, rally: 0 } });
        const served = clients[0].last('state').view;
        expect(served.rallies).toBe(1);
        const arrival = arrivalOf(served.flight);
        server.clock.now += (arrival + 25) * 1000 / 60;
        const x = Math.max(-100, Math.min(100, Math.round(endX(served.flight) * 100)));
        await clients[1 - first].send('command', { command: { type: 'swing', x, aim: 0, power: 40, cut: false, rally: 1, at: arrival } });
        expect(clients[0].last('state').view.rallies).toBe(2);
    });
});

describe('時刻の早送り', () => {
    it('端末から送っても、サーバーは時刻を飛ばさない', () => {
        const game = definition.create({
            players: [{ name: 'a', isCPU: false }, { name: 'b', isCPU: false }], random: () => 0.5, settings: definition.settings.defaults(), now: 0
        });
        const before = game.frame;
        definition.actions.command({ game, seat: 0, message: { command: { type: 'move', x: 0, advance: 600 } }, reject: () => {}, ignore: () => {}, now: () => 0 });
        expect(game.skew).toBe(0);
        expect(game.frame).toBe(before);
    });
});
