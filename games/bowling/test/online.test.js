import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';
import { simulateThrow, ALL_STANDING } from '../public/js/physics.js';

testOnline({ definition, suggest });
testOnline({ definition, suggest, humans: 3 });

describe('オンライン対戦（ボウリング）', () => {
    it('ロビーで決めた強さで始まり、投げた結果は全員に同じ出来事で届く（シードは入らない）', async () => {
        const server = createTestServer(definition);
        const [a, b, c] = await server.createRoom(['あお', 'あか', 'きみ']);
        await a.send('setSettings', { settings: { level: 'easy' } });
        expect(b.last('lobby').settings).toEqual({ level: 'easy', mode: 'standard' });
        await a.send('start');
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.level).toBe('easy');
        const views = [a, b, c].map(x => x.last('state').view);
        expect(views.map(v => v.seat)).toEqual([0, 1, 2]);
        expect(new Set(views.map(v => v.current)).size).toBe(1);
        expect(JSON.stringify(views)).not.toContain('seed');

        // 先頭の人が投げる：サーバーが倒れ方を決め、投げ方・立っていたピン・倒れたピンが出来事で全員に届く
        const command = { type: 'throw', x: 0.2, angle: -0.0068, power: 0.62, hook: 0 };
        await a.send('command', { command });
        const events = [a, b, c].map(x => x.last('state').view.events.find(e => e.type === 'throw'));
        expect(events[0]).toBeTruthy();
        expect(events[1]).toEqual(events[0]);
        expect(events[2]).toEqual(events[0]);
        // 画面が同じ物理で再生しても、サーバーの結果と同じになる
        const again = simulateThrow({ standing: events[0].standing, params: events[0].params, noise: events[0].noise });
        expect(again.down).toBe(events[0].down);
        expect(events[0].standing).toBe(ALL_STANDING);
    });

    it('自分の番でない人の操作は断られ、状態は変わらない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('start');
        const before = JSON.stringify((await server.store.getRoom(a.last('joined').roomCode)).game.commands);
        await b.send('command', { command: { type: 'throw', x: 0, angle: 0, power: 0.5, hook: 0 } });
        const after = JSON.stringify((await server.store.getRoom(a.last('joined').roomCode)).game.commands);
        expect(after).toBe(before);
    });
});
