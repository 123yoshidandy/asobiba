import { describe, it, expect, vi } from 'vitest';
import { MemoryStore } from '../server/memory-store.js';
import { createTestServer } from '../server/testing.js';
import turnGame from '../examples/turn-game.js';

// AWS SDK は Lambda の側にあり、手元には入れていないので差し替える（router は保存先に MemoryStore を渡して試す）
// API Gateway への送信は、送ったものを記録するだけにする
const sent = [];
vi.mock('@aws-sdk/client-dynamodb', () => ({ DynamoDBClient: class {}, ConditionalCheckFailedException: class extends Error {} }));
vi.mock('@aws-sdk/lib-dynamodb', () => {
    const command = (name) => class { constructor(input) { this.name = name; this.input = input; } };
    return {
        DynamoDBDocumentClient: { from: () => null },
        GetCommand: command('Get'), PutCommand: command('Put'), DeleteCommand: command('Delete'), ScanCommand: command('Scan')
    };
});
vi.mock('@aws-sdk/client-apigatewaymanagementapi', () => ({
    ApiGatewayManagementApiClient: class {
        async send(command) { sent.push({ connectionId: command.input.ConnectionId, message: JSON.parse(command.input.Data) }); }
    },
    PostToConnectionCommand: class { constructor(input) { this.input = input; } }
}));

const { createRouter } = await import('../server/router.js');

const event = (routeKey, connectionId, extra = {}) => ({
    requestContext: { routeKey, connectionId, domainName: 'example.invalid', stage: 'prod' },
    ...extra
});
const body = (message) => JSON.stringify(message);
const received = (connectionId, type) => sent.filter(entry => entry.connectionId === connectionId && entry.message.type === type);

// ゲームの定義を名前で読み込む（turnGame を、名前だけ違う2つのゲームとして使う）
function fakeGames(names) {
    const load = vi.fn(async (name) => (names.includes(name) ? { default: turnGame } : null));
    return { load };
}

describe('router（1つの API で複数のゲーム）', () => {
    it('?game= のゲームで接続し、接続のゲームを記録して、部屋を作って対戦を始められる', async () => {
        sent.length = 0;
        const store = new MemoryStore();
        const { load } = fakeGames(['azul', 'go']);
        const route = createRouter({ loadGame: load, store, now: () => 1_000_000 });

        expect(await route(event('$connect', 'c1', { queryStringParameters: { game: 'azul' } }))).toEqual({ statusCode: 200 });
        expect(await store.getConnectionGame('c1')).toEqual({ game: 'azul', expiresAt: 1000 + 2 * 24 * 3600 });
        await route(event('$connect', 'c2', { queryStringParameters: { game: 'go' } }));

        // 部屋を作る（azul の接続）と、部屋の gameName が azul になり、キーはゲームに縛られない
        await route(event('$default', 'c1', { body: body({ action: 'create', name: 'あお' }) }));
        const joined = received('c1', 'joined')[0];
        expect(joined).toBeTruthy();
        const code = joined.message.roomCode;
        const room = await store.getRoom(code);
        expect(room.gameName).toBe('azul');
        expect(room.players.map(player => player.name)).toEqual(['あお']);

        // go の接続からは、その部屋に入れない（部屋番号が全ゲーム共通でも、ゲームが違う部屋は見つからない）
        await route(event('$default', 'c2', { body: body({ action: 'join', roomCode: code, name: 'みどり' }) }));
        expect(received('c2', 'error')[0]?.message.code).toBe('room_not_found');
        expect((await store.getRoom(code)).players).toHaveLength(1);

        // azul の別の接続は入れて、対戦を始められる
        await route(event('$connect', 'c3', { queryStringParameters: { game: 'azul' } }));
        await route(event('$default', 'c3', { body: body({ action: 'join', roomCode: code, name: 'みどり' }) }));
        expect(received('c3', 'joined')).toHaveLength(1);
        await route(event('$default', 'c1', { body: body({ action: 'start' }) }));
        expect((await store.getRoom(code)).status).toBe('playing');

        await route(event('$disconnect', 'c1'));
        expect(await store.getConnectionGame('c1')).toBeNull();
        // 定義の読み込みは、router の確認と部屋の処理でゲームごとに1回ずつ
        expect(load.mock.calls.filter(([name]) => name === 'azul')).toHaveLength(2);
        expect(load.mock.calls.filter(([name]) => name === 'go')).toHaveLength(2);
    });

    it('知らないゲーム・形の違う名前・名前なしは、接続を 400 で断り、読み込みもしない', async () => {
        const { load } = fakeGames(['azul']);
        const route = createRouter({ loadGame: load, store: new MemoryStore(), log: () => {} });
        for (const game of ['chess', '../azul', 'Azul', undefined]) {
            const query = game === undefined ? {} : { queryStringParameters: { game } };
            expect(await route(event('$connect', 'c1', query))).toEqual({ statusCode: 400 });
        }
        expect(load.mock.calls.map(([name]) => name)).toEqual(['chess']); // 形の違う名前は読み込みにも行かない
    });

    it('Lambda が入れ替わっても、記録した接続のゲームを保存先から読んで渡す', async () => {
        const store = new MemoryStore();
        const first = fakeGames(['azul']);
        await createRouter({ loadGame: first.load, store })(event('$connect', 'c1', { queryStringParameters: { game: 'azul' } }));

        sent.length = 0;
        const second = fakeGames(['azul']);
        const route = createRouter({ loadGame: second.load, store });
        await route(event('$default', 'c1', { body: body({ action: 'create', name: 'あお' }) }));
        expect(received('c1', 'joined')).toHaveLength(1);
        expect((await store.getRoom(received('c1', 'joined')[0].message.roomCode)).gameName).toBe('azul');
    });

    it('まとめた入口でも、1接続あたりの送信回数の上限が呼び出しをまたいで効く', async () => {
        sent.length = 0;
        const limited = { ...turnGame, messagesPerSecond: 1, messagesBurst: 3 };
        const route = createRouter({ loadGame: async () => ({ default: limited }), store: new MemoryStore(), now: () => 1_000_000 });
        await route(event('$connect', 'c1', { queryStringParameters: { game: 'azul' } }));
        for (let i = 0; i < 10; i++) await route(event('$default', 'c1', { body: body({ action: 'ping' }) }));
        expect(received('c1', 'pong')).toHaveLength(3);
    });

    it('ゲームの分からない接続のメッセージは 400、切断は 200 で済ませる', async () => {
        const { load } = fakeGames(['azul']);
        const route = createRouter({ loadGame: load, store: new MemoryStore(), log: () => {} });
        expect(await route(event('$default', 'zz', { body: '{}' }))).toEqual({ statusCode: 400 });
        expect(await route(event('$disconnect', 'zz'))).toEqual({ statusCode: 200 });
    });
});

describe('keyPrefix（1つの保存場所に複数のゲーム）', () => {
    it('同じ部屋番号でもゲームが違えば別の部屋で、ほかのゲームの部屋には入れない', async () => {
        const shared = new MemoryStore();
        const a = createTestServer(turnGame, { store: new MemoryStore({ keyPrefix: 'a', from: shared }) });
        const b = createTestServer(turnGame, { store: new MemoryStore({ keyPrefix: 'b', from: shared }) });
        const [hostA] = await a.createRoom(['あお']);
        const [hostB] = await b.createRoom(['みどり']);
        // 乱数が同じなので部屋番号も同じになる
        expect(hostA.last('joined').roomCode).toBe(hostB.last('joined').roomCode);
        expect([...shared.rooms.keys()].sort()).toEqual([`a#${hostA.last('joined').roomCode}`, `b#${hostB.last('joined').roomCode}`]);

        const guest = b.connect();
        await guest.send('join', { roomCode: hostA.last('joined').roomCode, name: 'き' });
        expect((await b.store.getRoom(hostB.last('joined').roomCode)).players.map(p => p.name)).toEqual(['みどり', 'き']);
        expect((await a.store.getRoom(hostA.last('joined').roomCode)).players.map(p => p.name)).toEqual(['あお']);
    });

    it('公開の部屋の一覧は、自分のゲームの部屋だけを返す', async () => {
        const shared = new MemoryStore();
        const a = createTestServer(turnGame, { store: new MemoryStore({ keyPrefix: 'a', from: shared }) });
        const b = createTestServer(turnGame, { store: new MemoryStore({ keyPrefix: 'b', from: shared }), seed: 7 });
        const host = a.connect();
        await host.send('create', { name: 'あお', public: true });
        expect(await a.store.listPublicRooms(0)).toHaveLength(1);
        expect(await b.store.listPublicRooms(0)).toHaveLength(0);
    });
});

describe('router は知らない名前を覚えない（#195）', () => {
    it('読み込めなかった名前は、次の接続で読み直す', async () => {
        let fail = true;
        const load = vi.fn(async (name) => {
            if (name !== 'azul') return null;
            if (fail) throw new Error('一時的な失敗');
            return { default: turnGame };
        });
        const route = createRouter({ loadGame: load, store: new MemoryStore(), log: () => {} });
        const connect = (id, game) => route(event('$connect', id, { queryStringParameters: { game } }));
        expect((await connect('c1', 'azul')).statusCode).toBe(400);
        fail = false;
        expect((await connect('c2', 'azul')).statusCode).toBe(200);
        await connect('c3', 'nope');
        await connect('c4', 'nope');
        expect(load.mock.calls.filter(([name]) => name === 'nope')).toHaveLength(2);
    });
});
