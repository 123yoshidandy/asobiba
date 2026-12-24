import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import game from '../server/src/game-definition.js';

// 手番の人の接続
const currentOf = (clients) => {
    const { currentPlayerId } = clients[0].last('state').view;
    return clients[currentPlayerId];
};

describe('オンライン対戦（ゲームの定義）', () => {
    it('部屋を作ると部屋番号とトークンが届き、参加者はロビーで互いを見られる', async () => {
        const server = createTestServer(game);
        const [a, b] = await server.createRoom(['あき', 'はる']);
        expect(a.last('joined').roomCode).toMatch(/^\d{4}$/);
        expect(b.last('joined').seat).toBe(1);
        expect(a.last('lobby').players.map(p => p.name)).toEqual(['あき', 'はる']);
        expect(JSON.stringify(b.last('lobby'))).not.toContain(a.last('joined').token);
    });

    it('1人では始められず、CPU を足しても人間が2人になるまで始められない（CPU は人数合わせ）。2人になればホストが始められる', async () => {
        const server = createTestServer(game);
        const [a] = await server.createRoom(['あき']);
        await a.send('start');
        expect(a.last('error').code).toBe('not_enough_players');

        await a.send('addCpu');
        await a.send('start');
        expect(a.last('error').code).toBe('need_humans');
        expect(a.last('lobby').status).toBe('lobby');
        expect(a.last('lobby').minHumans).toBe(2);

        const b = server.connect();
        await b.send('join', { roomCode: a.last('joined').roomCode, name: 'はる' });
        await a.send('start');
        expect(a.last('lobby').status).toBe('playing');
        expect(a.last('state').view.viewerId).toBe(0);
    });

    it('ゲームを始めると、それぞれに自分から見た状態が届き、山札の並びは送られない', async () => {
        const server = createTestServer(game);
        const [a, b] = await server.createRoom(['あき', 'はる']);
        await a.send('start');
        const v1 = a.last('state').view;
        const v2 = b.last('state').view;
        expect(v1.viewerId).toBe(0);
        expect(v2.viewerId).toBe(1);
        expect(v1.poolCount).toBe(40 - 8);
        expect(JSON.stringify(v1)).not.toContain('"pool"');
    });

    it('手番の人の操作は全員に届き、手番でない人の操作と代行の操作は断られる', async () => {
        const server = createTestServer(game);
        const clients = await server.createRoom(['あき', 'はる']);
        await clients[0].send('start');
        const current = currentOf(clients);
        const other = clients.find(c => c !== current);

        await other.send('command', { command: { type: 'draw' } });
        expect(other.last('error').message).toBe('あなたの番ではありません');
        await current.send('command', { command: { type: 'proxy' } });
        expect(current.last('error').code).toBe('rejected');

        await current.send('command', { command: { type: 'draw' } });
        expect(other.last('state').view.holding.from).toBe('pool');
        await current.send('command', { command: { type: 'discard' } });
        expect(other.last('state').view.table).toHaveLength(1);
        expect(other.last('state').view.currentPlayerId).toBe(clients.indexOf(other));
    });

    it('CPU の手はサーバーが進め、1手ずつ cpu: true で届く', async () => {
        const server = createTestServer(game);
        // 人間は2人必要。始めたあと、はるが抜けて席が CPU に替わる
        const [a, b] = await server.createRoom(['あき', 'はる']);
        await a.send('start');
        await b.send('leave');
        // CPU が先手なら、開始時に CPU の手が届いている。自分が打ったあとの CPU の手だけを数える
        expect(a.last('state').view.currentPlayerId).toBe(0);
        await a.send('command', { command: { type: 'draw' } });
        a.clear();
        await a.send('command', { command: { type: 'discard' } });
        expect(a.all('state').filter(m => m.cpu)).toHaveLength(2); // 引く／置く（場に出す）の2手
        expect(a.last('state').view.currentPlayerId).toBe(0);
    });

    it('接続が切れても、トークンで同じ席に戻ってゲームの続きが届く', async () => {
        const server = createTestServer(game);
        const [a, b] = await server.createRoom(['あき', 'はる']);
        await a.send('start');
        const b2 = await server.reconnect(b);
        expect(b2.last('joined').seat).toBe(1);
        expect(b2.last('state').view.viewerId).toBe(1);
        expect(a.last('lobby').players[1].connected).toBe(true);
    });

    it('対戦中に部屋を出た人の手番は、CPU が代わりに打つ', async () => {
        const server = createTestServer(game);
        const clients = await server.createRoom(['あき', 'はる']);
        await clients[0].send('start');
        const current = currentOf(clients);
        const other = clients.find(c => c !== current);

        await current.send('leave');
        const view = other.last('state').view;
        expect(view.players[clients.indexOf(current)].proxy).toBe(true);
        // 抜けた人の番は CPU が打ち終えて、残った人の番になっている
        expect(view.currentPlayerId).toBe(clients.indexOf(other));
        expect(other.all('state').filter(m => m.cpu).length).toBeGreaterThanOrEqual(2);
    });

    it('対戦後は、ホストが同じ顔ぶれで再戦でき、誰でも部屋に戻れる', async () => {
        const server = createTestServer(game);
        // 人間2人と CPU で始める（CPU は人数合わせ）
        const clients = await server.createRoom(['あき', 'はる']);
        const [a] = clients;
        await a.send('addCpu');
        await a.send('start');
        // 人間は手番のたびに引いて場に出し、CPU に勝たせて終わらせる
        for (let i = 0; i < 400 && a.last('lobby').status === 'playing'; i++) {
            const current = currentOf(clients);
            await current.send('command', { command: { type: 'draw' } });
            await current.send('command', { command: { type: 'discard' } });
        }
        expect(a.last('lobby').status).toBe('ended');
        expect(a.last('state').view.result).not.toBeNull();

        const matchId = a.last('lobby').matchId;
        await a.send('start');
        expect(a.last('lobby').status).toBe('playing');
        expect(a.last('lobby').matchId).not.toBe(matchId);
        expect(a.last('state').view.result).toBeNull();
    });

    it('ロビーでホストが抜けたら、次の人がホストを引き継ぐ', async () => {
        const server = createTestServer(game);
        const [a, b] = await server.createRoom(['あき', 'はる']);
        await a.send('leave');
        const lobby = b.last('lobby');
        expect(lobby.players.map(p => p.name)).toEqual(['はる']);
        expect(lobby.hostSeat).toBe(lobby.seat);
    });

    it('部屋はすべて公開で、作った人の名前と人数つきで一覧に出て、始まると消える', async () => {
        const server = createTestServer(game);
        const [host] = await server.createRoom(['あき']); // public を付けなくても公開になる
        const finder = server.connect();
        await finder.send('listRooms');
        expect(finder.last('rooms').rooms).toEqual([expect.objectContaining({
            roomCode: host.last('joined').roomCode, hostName: 'あき', players: 1, maxPlayers: 4
        })]);
        expect(JSON.stringify(finder.last('rooms'))).not.toContain(host.last('joined').token);
        await host.send('addCpu');
        // 人間が1人のあいだは始められず、一覧に残る
        await host.send('start');
        expect(host.last('error').code).toBe('need_humans');
        const joiner = server.connect();
        await joiner.send('join', { roomCode: host.last('joined').roomCode, name: 'はる' });
        await host.send('start');
        await finder.send('listRooms');
        expect(finder.last('rooms').rooms).toEqual([]);
    });
});

describe('観戦', () => {
    it('観戦者には山札の並びが入らないビューが届き、操作は断られる', async () => {
        const server = createTestServer(game);
        const clients = await server.createRoom(['あき', 'はる']);
        await clients[0].send('start');
        const watcher = server.connect();
        await watcher.send('join', { roomCode: clients[0].last('joined').roomCode, name: '見る人', spectate: true });
        const view = watcher.last('state').view;
        expect(view.viewerId).toBeNull();
        expect(view.pool).toBeUndefined();
        await watcher.send('command', { command: { type: 'draw' } });
        expect(watcher.last('error').code).toBe('spectator');
    });
});
