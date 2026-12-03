import { describe, it, expect, vi } from 'vitest';

// AWS SDK は Lambda の側にあり、手元には入れていないので、送る命令の中身だけを持つものに差し替える
vi.mock('@aws-sdk/client-dynamodb', () => ({
    DynamoDBClient: class {},
    ConditionalCheckFailedException: class extends Error {}
}));
vi.mock('@aws-sdk/lib-dynamodb', () => {
    const command = (name) => class { constructor(input) { this.name = name; this.input = input; } };
    return {
        DynamoDBDocumentClient: { from: () => null },
        GetCommand: command('Get'), PutCommand: command('Put'), DeleteCommand: command('Delete'), ScanCommand: command('Scan'),
        QueryCommand: command('Query')
    };
});

const { DynamoStore } = await import('../server/dynamo-store.js');

// pages を順に返すクライアント（送られた命令を sent に残す）
function fakeClient(pages) {
    const sent = [];
    return {
        sent,
        async send(command) {
            sent.push(command);
            return pages[sent.length - 1] ?? { Items: [] };
        }
    };
}

describe('DynamoStore の公開の部屋の一覧', () => {
    it('公開・ロビー・期限内の部屋だけを Scan で絞り、一覧に要る項目だけを読む', async () => {
        const client = fakeClient([{ Items: [{ code: '1234' }] }]);
        const rooms = await new DynamoStore('rooms', client).listPublicRooms(1000);

        expect(rooms).toEqual([{ code: '1234' }]);
        const [{ name, input }] = client.sent;
        expect(name).toBe('Scan');
        expect(input.TableName).toBe('rooms');
        expect(input.FilterExpression).toBe('begins_with(pk, :room) AND #isPublic = :true AND #status = :status AND #expiresAt > :now');
        expect(input.ExpressionAttributeValues).toEqual({ ':room': 'ROOM#', ':true': true, ':status': 'lobby', ':now': 1000 });
        expect(Object.values(input.ExpressionAttributeNames).sort())
            .toEqual(['code', 'createdAt', 'expiresAt', 'gameName', 'isPublic', 'players', 'settings', 'spectators', 'status']);
        expect(input.ExclusiveStartKey).toBeUndefined();
    });

    it('観戦の一覧では、対戦中（playing）の部屋で絞る', async () => {
        const client = fakeClient([{ Items: [] }]);
        await new DynamoStore('rooms', client).listPublicRooms(1000, { status: 'playing' });
        expect(client.sent[0].input.ExpressionAttributeValues[':status']).toBe('playing');
    });

    it('続きのページがあれば、続きから読んでつなげる', async () => {
        const client = fakeClient([
            { Items: [{ code: '1111' }], LastEvaluatedKey: { pk: 'ROOM#1111' } },
            { Items: [], LastEvaluatedKey: { pk: 'CONN#a' } },
            { Items: [{ code: '2222' }] }
        ]);
        const rooms = await new DynamoStore('rooms', client).listPublicRooms(1000);

        expect(rooms.map(room => room.code)).toEqual(['1111', '2222']);
        expect(client.sent.map(command => command.input.ExclusiveStartKey))
            .toEqual([undefined, { pk: 'ROOM#1111' }, { pk: 'CONN#a' }]);
    });

    it('読むページは10までで止める（テーブルが大きくなっても、1回の一覧で読みすぎない）', async () => {
        const client = fakeClient(Array.from({ length: 20 }, (_, i) => ({ Items: [{ code: String(i) }], LastEvaluatedKey: { pk: `ROOM#${i}` } })));
        const rooms = await new DynamoStore('rooms', client).listPublicRooms(1000);

        expect(client.sent).toHaveLength(10);
        expect(rooms).toHaveLength(10);
    });
});

describe('DynamoStore の keyPrefix（1つのテーブルに複数のゲーム）', () => {
    it('部屋を ROOM#ゲーム#番号 で読み書きし、公開の部屋の一覧もそのゲームの部屋に絞る', async () => {
        const client = fakeClient([{ Item: null }, {}, { Items: [] }]);
        const store = new DynamoStore('rooms', client, { keyPrefix: 'azul' });
        await store.getRoom('1234');
        await store.putRoom({ code: '1234', version: 1 }, 0, 1000);
        await store.listPublicRooms(1000);
        expect(client.sent[0].input.Key).toEqual({ pk: 'ROOM#azul#1234' });
        expect(client.sent[1].input.Item.pk).toBe('ROOM#azul#1234');
        expect(client.sent[2].input.ExpressionAttributeValues[':room']).toBe('ROOM#azul#');
    });

    it('keyPrefix がなければ今までどおりのキー、接続のゲームは GAME#接続ID に置く', async () => {
        const client = fakeClient([{ Item: null }, {}, { Item: { pk: 'GAME#c1', game: 'azul', expiresAt: 9 } }, {}]);
        const store = new DynamoStore('rooms', client);
        await store.getRoom('1234');
        await store.putConnectionGame('c1', 'azul', 9);
        expect(await store.getConnectionGame('c1')).toEqual({ game: 'azul', expiresAt: 9 });
        await store.deleteConnectionGame('c1');
        expect(client.sent[0].input.Key).toEqual({ pk: 'ROOM#1234' });
        expect(client.sent[1].input.Item).toEqual({ pk: 'GAME#c1', game: 'azul', expiresAt: 9 });
        expect(client.sent[3].input.Key).toEqual({ pk: 'GAME#c1' });
    });
});

describe('DynamoStore の移行前の部屋（旧キー）', () => {
    it('getLegacyRoom は ROOM#ゲーム#番号 で読み、移行の保存は今のキーに「まだない・同じ版・期限切れ」なら書ける条件にする', async () => {
        const client = fakeClient([{ Item: { pk: 'ROOM#azul#1234', code: '1234', version: 3 } }, {}]);
        const store = new DynamoStore('rooms', client);
        expect(await store.getLegacyRoom('azul', '1234')).toEqual({ code: '1234', version: 3 });
        await store.putRoom({ code: '1234', version: 4 }, 3, 1000, { legacy: true });
        expect(client.sent[0].input.Key).toEqual({ pk: 'ROOM#azul#1234' });
        expect(client.sent[1].input.Item.pk).toBe('ROOM#1234');
        expect(client.sent[1].input.ConditionExpression).toBe('attribute_not_exists(pk) OR version = :previous OR expiresAt <= :now');
        expect(client.sent[1].input.ExpressionAttributeValues).toEqual({ ':previous': 3, ':now': 1000 });
    });
});
