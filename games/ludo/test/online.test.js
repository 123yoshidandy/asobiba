import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });
testOnline({ definition, suggest, humans: 3 });

describe('オンライン対戦（ルドー）', () => {
    it('ロビーで決めた設定で始まり、サイコロの目は全員に同じに見える', async () => {
        const server = createTestServer(definition);
        const [a, b, c] = await server.createRoom(['あお', 'あか', 'きみ']);
        await a.send('setSettings', { settings: { level: 'easy', voidSixes: false, looseGoal: true } });
        expect(b.last('lobby').settings).toEqual({ level: 'easy', voidSixes: false, looseGoal: true, teams: false });
        await a.send('start');
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.level).toBe('easy');
        expect(room.game.options).toMatchObject({ voidSixes: false, looseGoal: true });
        const views = [a, b, c].map(x => x.last('state').view);
        expect(views.map(v => v.seat)).toEqual([0, 1, 2]);
        expect(views[0].options).toEqual({ voidSixes: false, looseGoal: true });
        expect(new Set(views.map(v => v.current)).size).toBe(1);
        expect(JSON.stringify(views)).not.toContain('seed');
    });
});
