import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { runShot } from '../public/js/physics.js';
import { chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';

testOnline({ definition, suggest: (game, seat) => chooseCpuCommand(game, seat, PROFILES.easy) });

describe('オンライン対戦（クロキノール）', () => {
    it('弾いた結果が両方の席と観戦に同じ盤で届き、端末でも同じ結果になる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['A', 'B']);
        await a.send('setSettings', { settings: { target: 100, level: 'easy' } });
        expect(b.last('lobby').settings).toEqual({ target: 100, level: 'easy' });
        await a.send('start');
        const watcher = server.connect();
        await watcher.send('join', { roomCode: a.last('joined').roomCode, name: 'みる', spectate: true });
        expect(watcher.last('state').view.seat).toBeNull();
        const thrower = [a, b][a.last('state').view.current];
        await thrower.send('command', { command: { type: 'flick', pos: 0, aim: 0, power: 0.44 } });
        const views = [a, b, watcher].map(c => c.last('state').view);
        expect(views[1].discs).toEqual(views[0].discs);
        expect(views[2].discs).toEqual(views[0].discs);
        const event = views[0].events.find(e => e.type === 'flick');
        expect(runShot(event.before, event.shot, event.seat, event.id).discs).toEqual(event.after);
    });
});
