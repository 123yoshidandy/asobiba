import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { decide } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';

// 共通の検査が使う「次の手」は、合法であればよいので、やさしい強さで足りる
const nextCommand = (game, seat) => (game.isOver() || game.current !== seat ? null : decide(createGameView(game, seat), 'easy'));

testOnline({ definition, suggest: nextCommand });

describe('オンライン対戦（チャンギ）', () => {
    it('漢の席から並びを選び、楚の番で始まる。相手の番には送れない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['A', 'B']);
        await a.send('start');
        const view = a.last('state').view;
        const [cho, han] = view.choSeat === 0 ? [a, b] : [b, a];
        await cho.send('command', { command: { type: 'setup', formation: 0 } });
        expect(cho.last('error')).toBeTruthy();
        await han.send('command', { command: { type: 'setup', formation: 3 } });
        await cho.send('command', { command: { type: 'setup', formation: 0 } });
        const after = cho.last('state').view;
        expect(after.phase).toBe('play');
        expect(after.myTurn).toBe(true);
        await cho.send('command', { command: { type: 'pass' } });
        expect(han.last('state').view.myTurn).toBe(true);
    });
});
