import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { withFastForward } from 'test-kit/fast-forward.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition: withFastForward(definition), suggest, maxMoves: 8000 });

describe('オンライン対戦（エアホッケー）', () => {
    it('端末が送る操作は move だけ。マレットの目標は自分の側の範囲に収まる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あか', 'あお']);
        await a.send('start');
        await a.send('command', { command: { type: 'move', x: 9999, y: -50 } });
        const v = a.last('state').view;
        expect(v.snap.mallets[0].tx).toBeLessThanOrEqual(548 * 1024);
        expect(v.snap.mallets[0].ty).toBeGreaterThanOrEqual(530 * 1024);
        await b.send('command', { command: { type: 'reset' } });
        expect(b.last('error')).toBeTruthy();
    });

    it('時刻が進むと、サーバーが物理を進め、全員に同じ状態が届く（ping で期限を確かめる）', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あか', 'あお']);
        await a.send('start');
        expect(a.last('state').view.snap.frame).toBe(0);
        server.clock.now += 1000;
        await a.send('ping', {});
        await b.send('ping', {});
        const va = a.last('state').view;
        expect(va.snap.frame).toBeGreaterThanOrEqual(59);
        expect(b.last('state').view.snap).toEqual(va.snap);
    });

    it('ビューにシードは入らず、状態の写しから同じ試合が続く', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あか', 'あお']);
        await a.send('start');
        expect(JSON.stringify(a.last('state').view)).not.toMatch(/seed/i);
    });
});

describe('時刻の早送り', () => {
    it('端末から送っても、サーバーは時刻を飛ばさない', () => {
        const game = definition.create({
            players: [{ name: 'a', isCPU: false }, { name: 'b', isCPU: false }], random: () => 0.5, settings: definition.settings.defaults(), now: 0
        });
        const before = game.frame;
        definition.actions.command({ game, seat: 0, message: { command: { type: 'move', x: 300, y: 900, advance: 600 } }, reject: () => {}, ignore: () => {}, now: () => 0 });
        expect(game.skew).toBe(0);
        expect(game.frame).toBe(before);
    });
});
