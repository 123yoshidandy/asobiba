import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest, humans: 3 });

describe('オンライン対戦（メキシカン・トレイン）', () => {
    it('自分の手札だけが届く。CPU の強さはロビーで決める。終わるまで、ほかの人の牌は届かない', async () => {
        const server = createTestServer(definition);
        const [a, b, c] = await server.createRoom(['あお', 'みどり', 'きいろ']);
        await a.send('setSettings', { settings: { level: 'easy', rounds: '4' } });
        await a.send('start');
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.options).toMatchObject({ level: 'easy', rounds: 4 });
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.hand.length).toBeGreaterThanOrEqual(15); // 最初の人は、出せなければ引く
        const text = JSON.stringify(view);
        expect(text).not.toContain('"hands"');
        expect(text).not.toContain('seed');
        expect(view.players.every(p => p.remaining.length === 0)).toBe(true);
        expect(c.last('state').view.hand).not.toEqual(view.hand);
        // ほかの人の牌（手札の中身）は、ビューのどこにも入らない
        const other = definition.restore(room.game).players[2].hand;
        other.filter(tile => !view.hand.includes(tile)).forEach(tile => expect(JSON.stringify(view.events.map(e => e.hand))).not.toContain(`"${tile}"`));
    });
});
