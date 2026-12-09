import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest, humans: 3 });

describe('オンライン対戦（7カードスタッド）', () => {
    it('自分の伏せ札だけが届く（表の札は全員に見える）。CPU の強さとハンド数はロビーで決める', async () => {
        const server = createTestServer(definition);
        const [a, b, c] = await server.createRoom(['あお', 'みどり', 'きいろ']);
        await a.send('setSettings', { settings: { level: 'easy', hands: '20' } });
        await a.send('start');
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.options).toMatchObject({ level: 'easy', hands: 20 });
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.handTotal).toBe(20);
        expect(view.down).toHaveLength(2);
        expect(view.players.map(p => p.up.length)).toEqual([1, 1, 1]);
        const text = JSON.stringify(view);
        expect(text).not.toContain('"downs"');
        expect(text).not.toContain('seed');
        expect(text).not.toContain('"deck"');
        // ほかの人の伏せ札は、届かない
        const game = definition.restore(room.game); // 保存してあるのは操作の記録だけ。再現して、全員の伏せ札を確かめる
        [0, 2].forEach(seat => game.players[seat].down.forEach(card => expect(text).not.toContain(`"${card}"`)));
        expect(c.last('state').view.down).not.toEqual(view.down);
    });
});
