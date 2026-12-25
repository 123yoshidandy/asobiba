import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';

testOnline({ definition, suggest: (game, seat) => chooseCpuCommand(game, seat, PROFILES.normal) });

describe('オンライン対戦（見えない合計）', () => {
    it('自分の札は届かず、ほかの人の札は届く。観戦には届かない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['A', 'B']);
        await a.send('start');
        const watcher = server.connect();
        await watcher.send('join', { roomCode: a.last('joined').roomCode, name: 'みる', spectate: true });
        const va = a.last('state').view;
        expect(va.players[va.seat].card).toBe(null);
        expect(va.players[1 - va.seat].card).not.toBe(null);
        expect(watcher.last('state').view.players.every(p => p.card === null)).toBe(true);
        expect(b.last('state').view.players[b.last('state').view.seat].card).toBe(null);
    });
});
