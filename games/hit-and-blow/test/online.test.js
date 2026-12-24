import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/hint.js';

testOnline({ definition, suggest, leaveContinues: false });

const start = async (settings = null) => {
    const server = createTestServer(definition);
    const clients = await server.createRoom(['あお', 'みどり']);
    if (settings) await clients[0].send('setSettings', { settings });
    await clients[0].send('start');
    const room = await server.store.getRoom(clients.code);
    return { server, clients, room };
};
const view = (client) => client.last('state').view;

describe('オンライン対戦（ヒット&ブロー）', () => {
    it('ロビーで決めた難しさで始まる', async () => {
        const { clients: [, b], room } = await start({ level: 'hard' });
        expect(room.game.level).toBe('hard');
        expect(view(b).config).toMatchObject({ length: 5, colors: 7, tries: 12 });
    });

    it('出題された並びは、回答側に届かない。出題した本人にだけ見える', async () => {
        const { clients: [a, b], room } = await start({ level: 'normal' });
        await a.send('command', { command: { type: 'setCode', code: [0, 1, 2, 3] } });
        expect(view(a).leg.secret).toEqual([0, 1, 2, 3]);
        expect(view(b).leg.secret).toBeNull();
        expect(view(b).leg.secretSet).toBe(true);
        expect(JSON.stringify(b.messages)).not.toContain('[0,1,2,3]');
        expect(JSON.stringify(b.messages)).not.toContain(String(room.game.seed));
    });

    it('その回が終わったら答えが見え、出題と回答が入れ替わる', async () => {
        const { clients: [a, b] } = await start({ level: 'normal' });
        await a.send('command', { command: { type: 'setCode', code: [0, 1, 2, 3] } });
        await b.send('command', { command: { type: 'guess', code: [0, 1, 2, 3] } });
        expect(view(b).legIndex).toBe(1);
        expect(view(b).legs[0].secret).toEqual([0, 1, 2, 3]);
        expect(view(b).current).toBe(1);
        expect(view(b).leg.secret).toBeNull();
        expect(view(a).leg.secretSet).toBe(false);
    });

    it('2回の回数で勝ち負けが決まり、勝った席が結果に出る', async () => {
        const { clients: [a, b], server } = await start({ level: 'normal' });
        await a.send('command', { command: { type: 'setCode', code: [0, 1, 2, 3] } });
        await b.send('command', { command: { type: 'guess', code: [5, 5, 5, 5] } });
        await b.send('command', { command: { type: 'guess', code: [0, 1, 2, 3] } });
        await b.send('command', { command: { type: 'setCode', code: [3, 2, 1, 0] } });
        await a.send('command', { command: { type: 'guess', code: [3, 2, 1, 0] } });
        expect(view(a).phase).toBe('end');
        expect(view(a).result.winners).toEqual([0]);
        const saved = (await server.store.getRoom(a.last('joined').roomCode)).game;
        expect(definition.result(definition.restore(saved))).toEqual({ winners: [0] });
    });

    it('自分の番でない操作や、正しくない並びは断る', async () => {
        const { clients: [a, b] } = await start();
        await b.send('command', { command: { type: 'setCode', code: [0, 1, 2, 3] } });
        expect(b.last('error').code).toBe('rejected');
        a.clear();
        await a.send('command', { command: { type: 'setCode', code: [0, 0, 9, 3] } });
        expect(a.last('error').code).toBe('rejected');
        expect(view(a).phase).toBe('setCode');
    });

    it('相手が部屋を出たら、残った人の勝ちで終わる', async () => {
        const { clients: [a, b] } = await start();
        await a.send('command', { command: { type: 'setCode', code: [0, 1, 2, 3] } });
        await a.send('leave');
        expect(view(b).phase).toBe('end');
        expect(view(b).result).toMatchObject({ winners: [1], abandoned: true });
    });

    it('保存した記録から復元しても、同じ局面になる', async () => {
        const { clients: [a, b], server } = await start();
        await a.send('command', { command: { type: 'setCode', code: [0, 1, 2, 3] } });
        await b.send('command', { command: { type: 'guess', code: [1, 0, 2, 5] } });
        const game = definition.restore((await server.store.getRoom(a.last('joined').roomCode)).game);
        expect(game.leg.guesses).toEqual([{ code: [1, 0, 2, 5], hit: 1, blow: 2 }]);
    });
});

describe('観戦', () => {
    it('観戦者のビューには、終局まで隠した並びが入らず、操作は断られる', async () => {
        const { server, clients } = await start({ lie: true });
        const watcher = server.connect();
        await watcher.send('join', { roomCode: clients.code, name: '見る人', spectate: true });
        const colors = view(clients[0]).config.colors;
        for (let i = 0; i < 100 && view(watcher).phase !== 'end'; i++) {
            const now = view(watcher);
            expect(now.legs.concat(now.leg).every(leg => leg.secret === null && leg.lieAt === null)).toBe(true);
            expect(now.legs.concat(now.leg).every(leg => leg.guesses.every(g => !g.truth))).toBe(true);
            const length = now.config.length;
            const code = Array.from({ length }, (_, n) => (n + i) % colors);
            const type = now.phase === 'setCode' ? 'setCode' : 'guess';
            await clients[now.current].send('command', { command: { type, code, lie: 0 } });
        }
        const last = view(watcher);
        expect(last.phase).toBe('end');
        expect(last.result).toBeTruthy();
        expect(last.leg.secret).toHaveLength(last.config.length);
        await watcher.send('command', { command: { type: 'guess', code: last.leg.secret } });
        expect(watcher.last('error').code).toBe('spectator');
    });
});
