import { describe, it, expect, vi } from 'vitest';
import {
    normalizeName, nameKey, resultOf, outcomeOf, matchRecord, createMatchRecorder, countersOf, statsFromItem, MemoryStatsStore,
    normalizeFavorites, MAX_FAVORITES
} from '../server/stats.js';
import { createStatsHandler, localRecord } from '../server/stats-handler.js';
import { createTestServer } from '../server/testing.js';
import { MemoryStore } from '../server/memory-store.js';
import { ConflictError } from '../server/room-service.js';

vi.mock('@aws-sdk/client-dynamodb', () => ({ DynamoDBClient: class {} }));
vi.mock('@aws-sdk/lib-dynamodb', () => {
    const command = (name) => class { constructor(input) { this.name = name; this.input = input; } };
    return {
        DynamoDBDocumentClient: { from: () => null }, GetCommand: command('Get'), TransactWriteCommand: command('TransactWrite'), UpdateCommand: command('Update'),
        PutCommand: command('Put'), QueryCommand: command('Query'), BatchWriteCommand: command('BatchWrite')
    };
});
const { DynamoStatsStore } = await import('../server/dynamo-stats-store.js');

const room = (players, extra = {}) => ({ code: '1234', createdAt: 5, matchId: 1, players, ...extra });
const human = (name) => ({ name, isCPU: false });
const cpu = (name) => ({ name, isCPU: true });

describe('名前', () => {
    it('全角・半角と前後の空白を揃え、| を除き、12文字までにする', () => {
        expect(normalizeName('  ＡＢＣ|１２３  ')).toBe('ABC123');
        expect(normalizeName('あいうえおかきくけこさしすせ')).toBe('あいうえおかきくけこさし');
    });

    it('キーは英字の大文字・小文字を区別せず、ロビーの仮の名前は誰でもない', () => {
        expect(nameKey('Aoi')).toBe(nameKey('aoi'));
        expect(nameKey('プレイヤー')).toBe('');
        expect(nameKey('   ')).toBe('');
    });
});

describe('結果の取り出し（resultOf）', () => {
    const three = room([human('A'), human('B'), cpu('C')]);

    it('定義の result があれば、それだけを使う（勝った席・順位・引き分け・協力）', () => {
        expect(resultOf({ result: () => ({ winners: [1] }) }, { winners: [0] }, three)).toEqual({ ranks: [2, 1, 2] });
        expect(resultOf({ result: () => ({ ranks: [3, 1, 2] }) }, {}, three)).toEqual({ ranks: [3, 1, 2] });
        expect(resultOf({ result: () => ({ draw: true }) }, {}, three)).toEqual({ ranks: [1, 1, 1] });
        expect(resultOf({ result: () => ({ coop: true, won: true }) }, {}, three)).toEqual({ coop: true, won: true });
        expect(resultOf({ result: () => null }, { winners: [0] }, three)).toBeNull();
    });

    it('game.result.standings（アズールの形）から順位を取る', () => {
        const game = { result: { standings: [{ seat: 2, rank: 1 }, { seat: 0, rank: 2 }, { seat: 1, rank: 2 }], winners: [2] } };
        expect(resultOf({}, game, three)).toEqual({ ranks: [2, 2, 1] });
    });

    it('ranking()・winners() のメソッド（世界の七不思議の形）から取る', () => {
        const game = { ranking() { return [{ seat: 1, rank: 1 }, { seat: 0, rank: 2 }, { seat: 2, rank: 3 }]; } };
        expect(resultOf({}, game, three)).toEqual({ ranks: [2, 1, 3] });
        expect(resultOf({}, { winners() { return [0, 2]; } }, three)).toEqual({ ranks: [1, 2, 1] });
    });

    it('winner の席の番号から取る。形が違う・空なら null（回数だけを数える）', () => {
        expect(resultOf({}, { winner: 0 }, three)).toEqual({ ranks: [1, 2, 2] });
        expect(resultOf({}, { winner: { name: 'A' } }, three)).toBeNull();
        expect(resultOf({}, { winners: [] }, three)).toBeNull();
        expect(resultOf({}, { winners: [7] }, three)).toBeNull();
        expect(resultOf({}, { get winners() { throw new Error('x'); }, winner: 1 }, three)).toEqual({ ranks: [2, 1, 2] });
    });

    it('順位から勝ち・負け・引き分けを決める（同点の勝ちは勝ち、全員同じなら引き分け）', () => {
        expect(outcomeOf([1, 1, 2], 0)).toBe('win');
        expect(outcomeOf([1, 1, 2], 2)).toBe('loss');
        expect(outcomeOf([1, 1], 1)).toBe('draw');
    });
});

describe('オンライン対戦の記録（matchRecord）', () => {
    it('人の席ごとに、結果と相手ごとの勝ち負けを作る。CPU の席は記録せず、CPU の相手ごとの行も作らない（#54）。名前のない席は数えない', () => {
        const record = matchRecord({
            gameName: 'azul', now: 9,
            room: room([human('あお'), human('みどり'), cpu('ルシア'), human('プレイヤー')]),
            result: { ranks: [1, 2, 3, 2] }
        });
        expect(record.id).toBe('online:azul:1234:5:1');
        expect(record.entries.map(e => [e.name, e.outcome])).toEqual([['あお', 'win'], ['みどり', 'loss']]);
        expect(record.entries[1].vs).toEqual([
            { name: 'あお', cpu: false, outcome: 'loss' },
            { name: 'プレイヤー', cpu: false, outcome: 'draw' }
        ]);
    });

    it('対戦の途中で抜けた席（left）は、記録の対象外。回数・勝ち負けを付けず、残った人の相手ごとの記録にも入れない', () => {
        const record = matchRecord({
            gameName: 'azul', now: 9,
            room: room([human('あお'), { ...human('みどり'), left: true }, human('きいろ')]),
            result: { ranks: [2, 1, 3] }
        });
        expect(record.entries.map(e => [e.name, e.outcome])).toEqual([['あお', 'loss'], ['きいろ', 'loss']]);
        expect(record.entries[0].vs).toEqual([{ name: 'きいろ', cpu: false, outcome: 'win' }]);
        expect(record.entries[1].vs).toEqual([{ name: 'あお', cpu: false, outcome: 'loss' }]);
    });

    it('2人のうち1人が抜けて CPU が引き継ぐと、残った人だけが記録され、相手ごとの記録はない（協力でも抜けた人は付けない）', () => {
        const record = matchRecord({
            gameName: 'g', room: room([human('あお'), { ...cpu('CPU'), left: false }, { ...human('みどり'), left: true }]),
            result: { ranks: [1, 2, 3] }
        });
        expect(record.entries).toEqual([{ name: 'あお', outcome: 'win', online: true, vs: [] }]);
        const coop = matchRecord({ gameName: 'g', room: room([human('A'), { ...human('B'), left: true }]), result: { coop: true, won: true } });
        expect(coop.entries.map(e => e.name)).toEqual(['A']);
    });

    it('自分で出て投了になった席（leaverLoses）は、負けとして数える。切断中に替えられた席は数えない', () => {
        const record = (extra) => matchRecord({ gameName: 'g', room: room([human('あお'), { ...human('みどり'), left: true, ...extra }]), result: { ranks: [1, 2] }, leaverLoses: true });
        expect(record({}).entries.map(e => [e.name, e.outcome, e.vs.map(v => [v.name, v.outcome])])).toEqual([
            ['あお', 'win', [['みどり', 'win']]], ['みどり', 'loss', [['あお', 'loss']]]
        ]);
        expect(record({ takenOver: true }).entries.map(e => [e.name, e.vs])).toEqual([['あお', []]]);
    });

    it('誰も抜けていない（left が false）ときは、これまでどおり全員が記録される', () => {
        const record = matchRecord({ gameName: 'g', room: room([{ ...human('A'), left: false }, { ...human('B'), left: false }]), result: { ranks: [1, 2] } });
        expect(record.entries.map(e => [e.name, e.outcome, e.vs.length])).toEqual([['A', 'win', 1], ['B', 'loss', 1]]);
    });

    it('協力のゲームは全員が同じ結果で、相手ごとの記録はない。結果が分からなければ回数だけ', () => {
        const players = [human('A'), human('B')];
        const coop = matchRecord({ gameName: 'g', room: room(players), result: { coop: true, won: false } });
        expect(coop.entries.map(e => [e.outcome, e.vs.length])).toEqual([['loss', 0], ['loss', 0]]);
        const unknown = matchRecord({ gameName: 'g', room: room(players), result: null });
        expect(unknown.entries[0]).toMatchObject({ outcome: null, vs: [{ name: 'B', cpu: false, outcome: null }] });
    });

    it('記録に失敗しても投げず、ログに1行残す', async () => {
        const log = vi.fn();
        const recorder = createMatchRecorder({ gameName: 'g', definition: {}, store: { record: () => Promise.reject(new Error('down')) }, log });
        await recorder({ room: room([human('A'), human('B')]), game: { winner: 0 } });
        expect(log).toHaveBeenCalledWith(expect.objectContaining({ event: 'stats_failed', message: 'down' }));
    });
});

describe('保存の形とメモリの保存先', () => {
    it('数える名前は平らにし、同じ人の分は足し合わせる', () => {
        expect(countersOf('azul', [
            { outcome: 'win', online: true, vs: [{ name: 'B', cpu: false, outcome: 'win' }] },
            { outcome: null, online: false, vs: [] }
        ])).toEqual({ 'on|azul|p': 1, 'on|azul|w': 1, 'off|azul|p': 1, 'v|azul|h|B|p': 1, 'v|azul|h|B|w': 1 });
    });

    it('CPU の相手ごとの行は足さない（回数・勝ち負けは数える）', () => {
        expect(countersOf('azul', [
            { outcome: 'loss', online: true, vs: [{ name: 'ルシア', cpu: true, outcome: 'win' }, { name: 'B', cpu: false, outcome: 'loss' }] }
        ])).toEqual({ 'on|azul|p': 1, 'on|azul|l': 1, 'v|azul|h|B|p': 1, 'v|azul|h|B|l': 1 });
    });

    it('同じ id は2回数えず、ゲームごと・相手ごとの数を返す。名前の大文字・小文字は同じ人', async () => {
        const store = new MemoryStatsStore();
        const record = matchRecord({ gameName: 'azul', now: 5, room: room([human('Aoi'), cpu('ルシア')]), result: { ranks: [1, 2] } });
        expect(await store.record(record)).toBe(true);
        expect(await store.record(record)).toBe(false);
        await store.record(localRecord({ id: 'azul-000001', name: 'aoi', game: 'azul', outcome: 'loss' }, 10));
        await store.record(localRecord({ id: 'sw-000001', name: 'AOI', game: 'seven-wonders', outcome: 'draw' }, 11));
        const stats = await store.get('AOI');
        expect(stats.name).toBe('AOI');
        expect(stats.games.azul).toEqual({
            online: { plays: 1, wins: 1, losses: 0, draws: 0 },
            offline: { plays: 1, wins: 0, losses: 1, draws: 0 },
            legacy: null,
            plays: 2, wins: 1, losses: 1, draws: 0,
            vs: [],
            lastPlayedAt: 10
        });
        expect(stats.games['seven-wonders']).toMatchObject({ offline: { plays: 1, draws: 1 }, online: { plays: 0 }, plays: 1, draws: 1, lastPlayedAt: 11 });
        expect(await store.get('だれか')).toEqual({ name: 'だれか', games: {} });
    });

    it('項目の中の、形の違う名前は読み飛ばす', () => {
        expect(statsFromItem({ pk: 'USER#a', name: 'a', 'on|azul|p': 1, 'x|azul': 2, 'on|../x|p': 3, 'off|azul|z': 4 }).games).toEqual({
            azul: {
                online: { plays: 1, wins: 0, losses: 0, draws: 0 }, offline: { plays: 0, wins: 0, losses: 0, draws: 0 },
                legacy: null, plays: 1, wins: 0, losses: 0, draws: 0, vs: [], lastPlayedAt: null
            }
        });
    });

    it('最後に遊んだ時刻（t|<ゲーム>）は大きいほうを残して返す。ない古い項目は null', async () => {
        const store = new MemoryStatsStore();
        await store.record(localRecord({ id: 'azul-000002', name: 'Aoi', game: 'azul', outcome: 'win' }, 300));
        await store.record(localRecord({ id: 'azul-000003', name: 'Aoi', game: 'azul', outcome: 'win' }, 200));
        expect((await store.get('aoi')).games.azul.lastPlayedAt).toBe(300);
        expect(statsFromItem({ 'off|azul|p': 1, 't|azul': 1234, 'off|qwixx|p': 2, 't|../x': 9 }).games).toMatchObject({
            azul: { lastPlayedAt: 1234 }, qwixx: { lastPlayedAt: null }
        });
    });

    it('分ける前の記録（p|・w|・o|…）は legacy として返し、合計にも入れる。以前の CPU の相手ごとの行は返さない', () => {
        const stats = statsFromItem({
            pk: 'USER#a', name: 'a',
            'p|azul': 5, 'w|azul': 3, 'l|azul': 1, 'd|azul': 1, 'o|azul': 2,
            'on|azul|p': 1, 'on|azul|w': 1, 'off|azul|p': 2, 'off|azul|l': 2,
            'v|azul|c|ルシア|p': 2, 'v|azul|c|ルシア|w': 1, 'v|azul|h|B|p': 1, 'v|azul|h|B|w': 1
        }).games.azul;
        expect(stats.legacy).toEqual({ plays: 5, wins: 3, losses: 1, draws: 1, online: 2 });
        expect(stats.online).toEqual({ plays: 1, wins: 1, losses: 0, draws: 0 });
        expect(stats.offline).toEqual({ plays: 2, wins: 0, losses: 2, draws: 0 });
        expect(stats).toMatchObject({ plays: 8, wins: 4, losses: 3, draws: 1 });
        expect(stats.vs).toEqual([{ name: 'B', cpu: false, plays: 1, wins: 1, losses: 0, draws: 0 }]);
    });
});

describe('DynamoStatsStore', () => {
    const fakeClient = (reply = () => ({})) => {
        const sent = [];
        return { sent, async send(command) { sent.push(command); return reply(command); } };
    };

    it('印の Put（なければだけ）と、利用者ごとの ADD を1つのトランザクションにする', async () => {
        const client = fakeClient();
        const record = matchRecord({ gameName: 'azul', now: 2_000_000, room: room([human('A'), human('B')]), result: { ranks: [1, 2] } });
        expect(await new DynamoStatsStore('stats', client).record(record)).toBe(true);
        const [{ name, input }] = client.sent;
        expect(name).toBe('TransactWrite');
        const [marker, a, b] = input.TransactItems;
        expect(marker.Put).toMatchObject({ TableName: 'stats', Item: { pk: 'RESULT#online:azul:1234:5:1', expiresAt: 2000 + 90 * 24 * 3600 }, ConditionExpression: 'attribute_not_exists(pk)' });
        expect(a.Update.Key).toEqual({ pk: 'USER#a' });
        expect(a.Update.UpdateExpression).toMatch(/^SET #name = :name, #updatedAt = :at, #last = :at ADD #c0 :c0, /);
        expect(a.Update.ExpressionAttributeNames['#last']).toBe('t|azul');
        expect(a.Update.ExpressionAttributeValues[':at']).toBe(2_000_000);
        expect(Object.values(a.Update.ExpressionAttributeNames)).toContain('v|azul|h|B|w');
        expect(b.Update.Key).toEqual({ pk: 'USER#b' });
    });

    it('印がもうあれば（数え済み）false を返し、ほかの失敗は投げる', async () => {
        const canceled = Object.assign(new Error('x'), { name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'ConditionalCheckFailed' }, { Code: 'None' }] });
        const record = localRecord({ id: 'abcdef', name: 'A', game: 'azul', outcome: 'win' });
        expect(await new DynamoStatsStore('stats', fakeClient(() => { throw canceled; })).record(record)).toBe(false);
        await expect(new DynamoStatsStore('stats', fakeClient(() => { throw new Error('boom'); })).record(record)).rejects.toThrow('boom');
    });

    it('記録は USER#<キー> を読んで返す', async () => {
        const client = fakeClient(() => ({ Item: { pk: 'USER#a', name: 'A', 'p|azul': 3, 'w|azul': 2 } }));
        const stats = await new DynamoStatsStore('stats', client).get(' a ');
        expect(client.sent[0].input).toEqual({ TableName: 'stats', Key: { pk: 'USER#a' } });
        expect(stats.games.azul.legacy).toEqual({ plays: 3, wins: 2, losses: 0, draws: 0, online: 0 });
        expect(stats.games.azul).toMatchObject({ plays: 3, wins: 2, vs: [] });
    });

    it('お気に入りは USER#<キー> の favorites だけを読み、置き換えは数に触らず SET する', async () => {
        const client = fakeClient((command) => (command.name === 'Get' ? { Item: { favorites: ['go', 'azul'] } } : {}));
        const store = new DynamoStatsStore('stats', client);
        expect(await store.getFavorites('A')).toEqual({ name: 'A', games: ['azul', 'go'] });
        expect(client.sent[0].input).toMatchObject({ Key: { pk: 'USER#a' }, ProjectionExpression: '#favorites' });
        await store.setFavorites('A', ['azul']);
        expect(client.sent[1].name).toBe('Update');
        expect(client.sent[1].input).toMatchObject({
            Key: { pk: 'USER#a' },
            UpdateExpression: 'SET #favorites = :games, #name = if_not_exists(#name, :name)',
            ExpressionAttributeValues: { ':games': ['azul'], ':name': 'A' }
        });
        expect(await store.getFavorites('プレイヤー')).toEqual({ name: 'プレイヤー', games: [] });
        expect(client.sent).toHaveLength(2);
    });
});

describe('お気に入り', () => {
    it('一覧は重なりを除いて名前の順にし、形の違うもの・多すぎるものは null', () => {
        expect(normalizeFavorites(['go', 'azul', 'go'])).toEqual(['azul', 'go']);
        expect(normalizeFavorites([])).toEqual([]);
        expect(normalizeFavorites('azul')).toBeNull();
        expect(normalizeFavorites(['../x'])).toBeNull();
        expect(normalizeFavorites(Array.from({ length: MAX_FAVORITES + 1 }, (_, i) => `g${i}`))).toBeNull();
    });

    it('メモリの保存先：名前の大文字・小文字は同じ人で、記録の数とは別に持つ', async () => {
        const store = new MemoryStatsStore();
        await store.record(localRecord({ id: 'azul-000001', name: 'Aoi', game: 'azul', outcome: 'win' }, 1));
        await store.setFavorites('aoi', ['azul', 'go']);
        expect(await store.getFavorites('AOI')).toEqual({ name: 'AOI', games: ['azul', 'go'] });
        expect((await store.get('Aoi')).games).toEqual({ azul: expect.objectContaining({ plays: 1, wins: 1 }) });
        await store.setFavorites('みどり', ['go']);
        expect(await store.get('みどり')).toEqual({ name: 'みどり', games: {} });
        expect(await store.getFavorites('だれか')).toEqual({ name: 'だれか', games: [] });
    });
});

describe('記録の HTTP の入口（createStatsHandler）', () => {
    const call = (handler, method, path, { query, body } = {}) => handler({
        rawPath: path, queryStringParameters: query, requestContext: { http: { method } },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
    });
    const parse = (response) => ({ ...response, json: response.body ? JSON.parse(response.body) : null });

    it('POST /results で数え、同じ id の2回目は duplicate。GET /stats で読める', async () => {
        const handler = createStatsHandler({ store: new MemoryStatsStore(), now: () => 1 });
        const body = { id: 'azul-123456', name: 'あお', game: 'azul', outcome: 'win' };
        expect(parse(await call(handler, 'POST', '/results', { body })).json).toEqual({ ok: true, duplicate: false });
        expect(parse(await call(handler, 'POST', '/results', { body })).json).toEqual({ ok: true, duplicate: true });
        const response = parse(await call(handler, 'GET', '/stats', { query: { name: 'あお' } }));
        expect(response.statusCode).toBe(200);
        expect(response.headers['Access-Control-Allow-Origin']).toBe('*');
        expect(response.json.games.azul).toMatchObject({ offline: { plays: 1, wins: 1 }, online: { plays: 0 }, legacy: null, plays: 1, wins: 1 });
    });

    it('形の違う本文・名前・ゲーム・結果は 400、知らない道は 404、保存先の失敗は 500', async () => {
        const handler = createStatsHandler({ store: new MemoryStatsStore() });
        const ok = { id: 'azul-123456', name: 'あお', game: 'azul', outcome: 'win' };
        for (const body of ['{', [], { ...ok, name: '' }, { ...ok, game: '../x' }, { ...ok, id: 'a b' }, { ...ok, outcome: 'great' }, 'x'.repeat(3000)]) {
            expect((await call(handler, 'POST', '/results', { body })).statusCode).toBe(400);
        }
        expect((await call(handler, 'GET', '/stats', { query: {} })).statusCode).toBe(400);
        expect((await call(handler, 'GET', '/nothing')).statusCode).toBe(404);
        const broken = createStatsHandler({ store: { get: () => Promise.reject(new Error('down')) }, log: () => {} });
        expect((await call(broken, 'GET', '/stats', { query: { name: 'A' } })).statusCode).toBe(500);
    });

    it('PUT /favorites で置き換え、GET /favorites で読める。CORS は PUT も許す', async () => {
        const handler = createStatsHandler({ store: new MemoryStatsStore() });
        const put = parse(await call(handler, 'PUT', '/favorites', { body: { name: 'あお', games: ['go', 'azul', 'go'] } }));
        expect(put.statusCode).toBe(200);
        expect(put.json).toEqual({ name: 'あお', games: ['azul', 'go'] });
        expect(put.headers['Access-Control-Allow-Methods']).toContain('PUT');
        expect(parse(await call(handler, 'GET', '/favorites', { query: { name: 'あお' } })).json).toEqual({ name: 'あお', games: ['azul', 'go'] });
        await call(handler, 'PUT', '/favorites', { body: { name: 'あお', games: [] } });
        expect(parse(await call(handler, 'GET', '/favorites', { query: { name: 'あお' } })).json.games).toEqual([]);
        // 124 本ぶんの長い一覧も受け取れる
        const many = Array.from({ length: 124 }, (_, i) => `game-with-a-long-name-${i}`);
        expect((await call(handler, 'PUT', '/favorites', { body: { name: 'あお', games: many } })).statusCode).toBe(200);
    });

    it('お気に入りの形の違う本文・名前は 400。保存先が持たなければ 404', async () => {
        const handler = createStatsHandler({ store: new MemoryStatsStore() });
        for (const body of ['{', { games: [] }, { name: 'プレイヤー', games: [] }, { name: 'あお' }, { name: 'あお', games: ['../x'] }, 'x'.repeat(30000)]) {
            expect((await call(handler, 'PUT', '/favorites', { body })).statusCode).toBe(400);
        }
        expect((await call(handler, 'GET', '/favorites', { query: {} })).statusCode).toBe(400);
        expect((await call(handler, 'POST', '/favorites', { body: { name: 'あお', games: [] } })).statusCode).toBe(404);
        const old = createStatsHandler({ store: { get: async () => ({}) } });
        expect((await call(old, 'GET', '/favorites', { query: { name: 'あお' } })).statusCode).toBe(404);
    });

    it('ローカルの記録の id は、ゲームと人ごとに分ける', () => {
        expect(localRecord({ id: 'seed-1', name: 'Aoi', game: 'azul', outcome: null }, 3)).toEqual({
            id: 'local:azul:aoi:seed-1', game: 'azul', at: 3, entries: [{ name: 'Aoi', outcome: null, online: false, vs: [] }]
        });
    });
});

// 1手で終わる2人のゲーム（先に押した人の勝ち）
const quickGame = {
    create: ({ players }) => ({ players: players.map(p => p.name), winner: null }),
    view: (game) => game,
    actions: { win: ({ game, seat }) => { game.winner = seat; } },
    isOver: (game) => game.winner !== null
};

describe('部屋の処理の onMatchEnd', () => {
    it('対戦が終わったことを保存できたら1回だけ呼び、終わったあとの保存や再戦の前には呼ばない', async () => {
        const ended = [];
        const server = createTestServer(quickGame, { onMatchEnd: async ({ room, game }) => { ended.push([room.matchId, room.status, game.winner]); } });
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        await b.send('win');
        expect(ended).toEqual([[1, 'ended', 1]]);
        await a.send('stamp', { stamp: 'x' });
        await b.send('leave');
        expect(ended).toHaveLength(1);
    });

    it('保存がぶつかってやり直しても、呼ぶのは保存できた1回だけ', async () => {
        const ended = [];
        const store = new MemoryStore();
        let fail = 0;
        const putRoom = store.putRoom.bind(store);
        store.putRoom = async (room, ...rest) => {
            if (room.status === 'ended' && fail++ === 0) throw new ConflictError();
            return putRoom(room, ...rest);
        };
        const server = createTestServer(quickGame, { store, onMatchEnd: async ({ room }) => { ended.push(room.reportedMatchId); } });
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        await a.send('win');
        expect(fail).toBe(2);
        expect(ended).toEqual([1]);
    });

    it('onMatchEnd が失敗しても、対戦の処理は続く', async () => {
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const server = createTestServer(quickGame, { onMatchEnd: async () => { throw new Error('down'); } });
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        await a.send('win');
        expect(b.last('lobby').status).toBe('ended');
        expect(log).toHaveBeenCalledWith(expect.stringContaining('match_end_failed'));
        log.mockRestore();
    });

    it('記録の関数とつなぐと、両方の人の記録になる', async () => {
        const stats = new MemoryStatsStore();
        const server = createTestServer(quickGame, { onMatchEnd: createMatchRecorder({ gameName: 'quick', definition: quickGame, store: stats }) });
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        await a.send('win');
        expect((await stats.get('あお')).games.quick).toMatchObject({ online: { plays: 1, wins: 1 }, offline: { plays: 0 }, vs: [{ name: 'みどり', wins: 1 }] });
        expect((await stats.get('みどり')).games.quick).toMatchObject({ online: { plays: 1, losses: 1 }, vs: [{ name: 'あお', losses: 1 }] });
    });
    it('3人のうち1人が切断したまま CPU に替わると、抜けた人には記録が付かず、残った人は勝ち負けが付く（相手ごとの記録に抜けた人は入らない）', async () => {
        const stats = new MemoryStatsStore();
        const game = { ...quickGame, allowCpu: true, onPlayerGone: () => {} };
        const server = createTestServer(game, { onMatchEnd: createMatchRecorder({ gameName: 'quick', definition: game, store: stats }) });
        const [a, b, c] = await server.createRoom(['あお', 'みどり', 'きいろ']);
        await a.send('start');
        await c.disconnect();
        server.clock.now += 30_000;
        await b.send('takeoverSeat', { seat: 2 });
        expect(b.last('error')).toBeUndefined();
        await a.send('win');
        expect((await stats.get('きいろ')).games?.quick).toBeUndefined();
        expect((await stats.get('あお')).games.quick).toMatchObject({ online: { plays: 1, wins: 1 }, vs: [{ name: 'みどり', wins: 1 }] });
        expect((await stats.get('みどり')).games.quick).toMatchObject({ online: { plays: 1, losses: 1 }, vs: [{ name: 'あお', losses: 1 }] });
        expect((await stats.get('あお')).games.quick.vs.map(v => v.name)).toEqual(['みどり']);
    });
});

describe('IP ごとの1日の上限（1.27.0）', () => {
    const call = (handler, method, path, { body, ip = '1.1.1.1' } = {}) => handler({
        rawPath: path, requestContext: { http: { method, sourceIp: ip } }, queryStringParameters: { name: 'あお' },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    const result = (n) => ({ id: `azul-${String(n).padStart(6, '0')}`, name: 'あお', game: 'azul', outcome: 'win' });
    const DAY = Date.UTC(2026, 0, 1, 12);

    it('POST /results は上限まで受け、超えたら 429。別の IP は通り、GET は数えず、数も増えない', async () => {
        const store = new MemoryStatsStore();
        const handler = createStatsHandler({ store, now: () => DAY, limits: { writes: 3 } });
        for (let n = 1; n <= 3; n++) expect((await call(handler, 'POST', '/results', { body: result(n) })).statusCode).toBe(200);
        expect((await call(handler, 'POST', '/results', { body: result(4) })).statusCode).toBe(429);
        expect((await store.get('あお')).games.azul.plays).toBe(3);
        expect((await call(handler, 'POST', '/results', { body: result(5), ip: '2.2.2.2' })).statusCode).toBe(200);
        for (let n = 0; n < 5; n++) expect((await call(handler, 'GET', '/stats')).statusCode).toBe(200);
    });

    it('PUT /favorites も同じ数に数える。日が変われば数え直す。形の違う本文は数えない', async () => {
        let now = DAY;
        const handler = createStatsHandler({ store: new MemoryStatsStore(), now: () => now, limits: { writes: 2 } });
        expect((await call(handler, 'PUT', '/favorites', { body: { name: 'あお', games: 'x' } })).statusCode).toBe(400);
        expect((await call(handler, 'PUT', '/favorites', { body: { name: 'あお', games: [] } })).statusCode).toBe(200);
        expect((await call(handler, 'POST', '/results', { body: result(1) })).statusCode).toBe(200);
        expect((await call(handler, 'PUT', '/favorites', { body: { name: 'あお', games: [] } })).statusCode).toBe(429);
        now += 24 * 3600 * 1000;
        expect((await call(handler, 'PUT', '/favorites', { body: { name: 'あお', games: [] } })).statusCode).toBe(200);
    });

    it('既定の上限は書き込み 1000 件・名前の変更 20 回。claimRate のない保存先は数えない', async () => {
        const { WRITES_PER_IP_PER_DAY, RENAMES_PER_IP_PER_DAY } = await import('../server/stats-handler.js');
        expect([WRITES_PER_IP_PER_DAY, RENAMES_PER_IP_PER_DAY]).toEqual([1000, 20]);
        const plain = createStatsHandler({ store: { get: async () => ({}), record: async () => true }, limits: { writes: 0 } });
        expect((await call(plain, 'POST', '/results', { body: result(1) })).statusCode).toBe(200);
    });

    it('DynamoStatsStore.claimRate は条件つきの ADD を送り、条件が外れたら false、ほかの失敗は投げる', async () => {
        const sent = [];
        const reply = (error) => ({ async send(command) { sent.push(command); if (error) throw error; return {}; } });
        expect(await new DynamoStatsStore('stats', reply()).claimRate('RATE#d#x', 5, 100)).toBe(true);
        expect(sent[0].name).toBe('Update');
        expect(sent[0].input).toMatchObject({ TableName: 'stats', Key: { pk: 'RATE#d#x' }, ConditionExpression: 'attribute_not_exists(#c) OR #c < :limit', ExpressionAttributeValues: { ':e': 100, ':limit': 5 } });
        expect(await new DynamoStatsStore('stats', reply(Object.assign(new Error('x'), { name: 'ConditionalCheckFailedException' }))).claimRate('p', 1, 1)).toBe(false);
        await expect(new DynamoStatsStore('stats', reply(new Error('boom'))).claimRate('p', 1, 1)).rejects.toThrow('boom');
    });
});

describe('名前の変更（POST /rename。1.27.0）', () => {
    const call = (handler, body, ip = '1.1.1.1') => handler({
        rawPath: '/rename', requestContext: { http: { method: 'POST', sourceIp: ip } }, body: typeof body === 'string' ? body : JSON.stringify(body)
    });
    const parse = (response) => ({ status: response.statusCode, json: response.body ? JSON.parse(response.body) : null });
    const play = (store, name, n, extra = {}) => store.record({ id: `r${n}`, game: 'azul', at: 1_000_000 + n, entries: [{ name, outcome: 'win', online: false, vs: [] }], ...extra });
    const historyOf = async (store, name) => (await store.history({ name, from: 0, to: 9_999_999_999_999, limit: 200, cursor: null })).items;

    it('数・お気に入り・履歴が新しい名前へ移り、旧名は空になる。同じ呼び出しを繰り返しても同じ', async () => {
        const store = new MemoryStatsStore();
        const handler = createStatsHandler({ store });
        await play(store, 'あお', 1);
        await play(store, 'あお', 2);
        await store.setFavorites('あお', ['azul']);
        const first = parse(await call(handler, { from: 'あお', to: 'みどり' }));
        expect(first).toEqual({ status: 200, json: { ok: true, name: 'みどり', done: true, moved: true } });
        expect((await store.get('みどり')).games.azul.offline.plays).toBe(2);
        expect(await store.getFavorites('みどり')).toEqual({ name: 'みどり', games: ['azul'] });
        expect(await historyOf(store, 'みどり')).toHaveLength(2);
        expect((await store.get('あお')).games).toEqual({});
        expect(await historyOf(store, 'あお')).toEqual([]);
        expect(store.moved.has('あお')).toBe(true);
        // もう一度：旧名の項目はないが、新名が旧名から移ったものなので、続きとして何もせず終わる
        expect(parse(await call(handler, { from: 'あお', to: 'みどり' })).json).toMatchObject({ ok: true, done: true, moved: true });
        expect((await store.get('みどり')).games.azul.offline.plays).toBe(2);
    });

    it('新しい名前にすでに記録があれば 409 で、どちらにも触らない', async () => {
        const store = new MemoryStatsStore();
        const handler = createStatsHandler({ store });
        await play(store, 'あお', 1);
        await play(store, 'みどり', 2);
        expect(parse(await call(handler, { from: 'あお', to: 'みどり' })).status).toBe(409);
        expect((await store.get('あお')).games.azul.offline.plays).toBe(1);
        expect((await store.get('みどり')).games.azul.offline.plays).toBe(1);
    });

    it('英字の大文字・小文字だけの違いは表示名だけ変える。記録がなければ moved: false（旧名の項目を作らない）', async () => {
        const store = new MemoryStatsStore();
        const handler = createStatsHandler({ store });
        await play(store, 'Aoi', 1);
        expect(parse(await call(handler, { from: 'Aoi', to: 'AOI' })).json).toEqual({ ok: true, name: 'AOI', done: true, moved: true });
        expect((await store.get('aoi')).name).toBe('AOI');
        expect(parse(await call(handler, { from: 'だれか', to: 'べつ' })).json).toEqual({ ok: true, name: 'べつ', done: true, moved: false });
        expect(store.users.has('だれか')).toBe(false);
        expect(store.users.has('べつ')).toBe(false);
    });

    it('履歴が多いときは、時間切れで done: false を返し、呼び直すと続きから進む', async () => {
        const store = new MemoryStatsStore();
        for (let n = 1; n <= 60; n++) await play(store, 'あお', n);
        let t = 0;
        const options = { budgetMs: 1, now: () => (t += 1) }; // 1回の呼び出しで1まとまり（25件）だけ進む
        const first = await store.renameUser('あお', 'みどり', options);
        expect(first).toMatchObject({ status: 'ok', done: false, moved: true });
        expect(await historyOf(store, 'みどり')).toHaveLength(25);
        expect((await store.renameUser('あお', 'みどり', options)).done).toBe(false);
        expect(await store.renameUser('あお', 'みどり', options)).toMatchObject({ done: true, moved: true });
        expect(await historyOf(store, 'みどり')).toHaveLength(60);
        expect(await historyOf(store, 'あお')).toEqual([]);
    });

    it('形の違う本文・使えない名前は 400、1 IP・1日の上限を超えたら 429', async () => {
        const handler = createStatsHandler({ store: new MemoryStatsStore(), limits: { renames: 2 } });
        for (const body of ['{', [], { from: '', to: 'a' }, { from: 'a', to: '' }, { from: 'a', to: 'プレイヤー' }, 'x'.repeat(3000)]) {
            expect((await call(handler, body)).statusCode).toBe(400);
        }
        expect((await call(handler, { from: 'a', to: 'b' })).statusCode).toBe(200);
        expect((await call(handler, { from: 'b', to: 'c' })).statusCode).toBe(200);
        expect((await call(handler, { from: 'c', to: 'd' })).statusCode).toBe(429);
        expect((await call(handler, { from: 'c', to: 'd' }, '9.9.9.9')).statusCode).toBe(200);
    });

    it('renameUser のない保存先では 404', async () => {
        const handler = createStatsHandler({ store: { get: async () => ({}) } });
        expect((await call(handler, { from: 'a', to: 'b' })).statusCode).toBe(404);
    });
});

describe('DynamoStatsStore.renameUser', () => {
    const OLD = { pk: 'USER#あお', name: 'あお', updatedAt: 500, favorites: ['azul'], 'off|azul|p': 2 };
    // reply(command) → 返り値。送ったものは sent に残る
    const fake = (reply) => {
        const sent = [];
        return { sent, async send(command) { sent.push(command); return reply(command); } };
    };
    const getFor = (items) => (command) => (command.name === 'Get' ? { Item: items[command.input.Key.pk] } : undefined);

    it('本体は1回の TransactWrite（新名への Put・旧名の Delete・30日の写し）で移す', async () => {
        const client = fake(getFor({ 'USER#あお': OLD }));
        const store = new DynamoStatsStore('stats', client);
        expect(await store.renameUser('あお', 'みどり', { now: () => 2_000_000 })).toEqual({ status: 'ok', name: 'みどり', done: true, moved: true });
        const transact = client.sent.find((command) => command.name === 'TransactWrite').input.TransactItems;
        expect(transact).toHaveLength(3);
        expect(transact[0].Put).toMatchObject({ TableName: 'stats', ConditionExpression: 'attribute_not_exists(pk)', Item: { pk: 'USER#みどり', name: 'みどり', movedFrom: 'あお', 'off|azul|p': 2, favorites: ['azul'] } });
        expect(transact[1].Delete).toMatchObject({ Key: { pk: 'USER#あお' }, ConditionExpression: '#updatedAt = :updatedAt', ExpressionAttributeValues: { ':updatedAt': 500 } });
        expect(transact[2].Put.Item).toMatchObject({ pk: 'MOVED#あお', 'off|azul|p': 2, expiresAt: 2000 + 30 * 24 * 3600 });
    });

    it('新名に記録があれば exists、旧名の記録が増えたときは読み直してやり直し、記録がなければ none', async () => {
        const canceled = (...codes) => Object.assign(new Error('x'), { name: 'TransactionCanceledException', CancellationReasons: codes.map((Code) => ({ Code })) });
        expect(await new DynamoStatsStore('stats', fake((c) => { if (c.name === 'TransactWrite') throw canceled('ConditionalCheckFailed', 'None', 'None'); return getFor({ 'USER#あお': OLD })(c); })).renameUser('あお', 'みどり')).toEqual({ status: 'exists' });
        let failures = 1;
        const retry = fake((c) => {
            if (c.name === 'TransactWrite' && failures-- > 0) throw canceled('None', 'ConditionalCheckFailed', 'None');
            return getFor({ 'USER#あお': OLD })(c);
        });
        expect(await new DynamoStatsStore('stats', retry).renameUser('あお', 'みどり')).toMatchObject({ status: 'ok', moved: true });
        expect(retry.sent.filter((c) => c.name === 'TransactWrite')).toHaveLength(2);
        expect(await new DynamoStatsStore('stats', fake(getFor({}))).renameUser('あお', 'みどり')).toEqual({ status: 'none', name: 'みどり', done: true, moved: false });
        // 旧名の項目はなく、新名が旧名から移ったもの：履歴の続きとして扱う
        const resumed = fake(getFor({ 'USER#みどり': { pk: 'USER#みどり', movedFrom: 'あお' } }));
        expect(await new DynamoStatsStore('stats', resumed).renameUser('あお', 'みどり')).toMatchObject({ status: 'ok', moved: true });
        expect(resumed.sent.some((c) => c.name === 'TransactWrite')).toBe(false);
    });

    it('大文字・小文字だけの違いは、表示名の SET だけ', async () => {
        const client = fake(getFor({ 'USER#aoi': { pk: 'USER#aoi', name: 'Aoi' } }));
        expect(await new DynamoStatsStore('stats', client).renameUser('Aoi', 'AOI')).toMatchObject({ status: 'ok', name: 'AOI', moved: true });
        expect(client.sent.map((c) => c.name)).toEqual(['Get', 'Update']);
        expect(client.sent[1].input).toMatchObject({ Key: { pk: 'USER#aoi' }, UpdateExpression: 'SET #name = :name' });
    });

    it('履歴は新 pk へ Put してから旧を Delete する。時間切れなら done: false', async () => {
        const history = Array.from({ length: 25 }, (_, n) => ({ pk: 'USER#あお', sk: `${n}#azul#x`, at: n }));
        const client = fake((c) => {
            if (c.name === 'Query') return { Items: history, LastEvaluatedKey: { pk: 'USER#あお', sk: 'x' } };
            if (c.name === 'BatchWrite') return {};
            return getFor({ 'USER#あお': OLD })(c);
        });
        let t = 0;
        const store = new DynamoStatsStore('stats', client, { historyTableName: 'history' });
        expect(await store.renameUser('あお', 'みどり', { budgetMs: 1, now: () => (t += 1) })).toMatchObject({ done: false, moved: true });
        const [put, del] = client.sent.filter((c) => c.name === 'BatchWrite').map((c) => c.input.RequestItems.history);
        expect(put).toHaveLength(25);
        expect(put[0].PutRequest.Item).toMatchObject({ pk: 'USER#みどり', sk: '0#azul#x', at: 0 });
        expect(del[0]).toEqual({ DeleteRequest: { Key: { pk: 'USER#あお', sk: '0#azul#x' } } });
        // 旧 pk に残りがなければ done
        const emptied = fake((c) => (c.name === 'Query' ? { Items: [] } : getFor({ 'USER#あお': OLD })(c)));
        expect(await new DynamoStatsStore('stats', emptied, { historyTableName: 'history' }).renameUser('あお', 'みどり')).toMatchObject({ done: true });
    });
});

describe('実在しないゲームの名前（#251）', () => {
    const call = (handler, method, rawPath, body, query) => handler({
        rawPath, queryStringParameters: query, body: body && JSON.stringify(body), requestContext: { http: { method, sourceIp: '1.1.1.1' } }
    });
    const result = (game, id) => ({ id, name: 'あお', game, outcome: 'win' });

    it('どんな名前の記録が保存されていても、記録と履歴の回数が読める', async () => {
        const handler = createStatsHandler({ store: new MemoryStatsStore() });
        await call(handler, 'POST', '/results', result('constructor', 'abcdef1'));
        await call(handler, 'POST', '/results', result('azul', 'abcdef2'));
        const stats = await call(handler, 'GET', '/stats', null, { name: 'あお' });
        expect(stats.statusCode).toBe(200);
        expect(JSON.parse(stats.body).games.constructor).toMatchObject({ plays: 1, wins: 1 });
        const summary = await call(handler, 'GET', '/history/summary', null, { name: 'あお' });
        expect(JSON.parse(summary.body).periods[0].games).toEqual({ constructor: 1, azul: 1 });
    });

    it('一覧（knownGames）を渡すと、そこにないゲームの結果は 400 で断る', async () => {
        const handler = createStatsHandler({ store: new MemoryStatsStore(), knownGames: ['azul'] });
        expect((await call(handler, 'POST', '/results', result('constructor', 'abcdef1'))).statusCode).toBe(400);
        expect((await call(handler, 'POST', '/results', result('no-such-game', 'abcdef2'))).statusCode).toBe(400);
        expect((await call(handler, 'POST', '/results', result('azul', 'abcdef3'))).statusCode).toBe(200);
    });

    it('お気に入りは、一覧にない名前を除く。保存済みの名前は残す', async () => {
        const store = new MemoryStatsStore();
        await store.setFavorites('あお', ['old-game']);
        const handler = createStatsHandler({ store, knownGames: ['azul'] });
        const response = await call(handler, 'PUT', '/favorites', { name: 'あお', games: ['azul', 'no-such-game', 'old-game'] });
        expect(JSON.parse(response.body).games).toEqual(['azul', 'old-game']);
    });
});

describe('退出で決着した対戦の記録（leaveEffect: lose。1.34.0）', () => {
    it('定義の result を見ずに、出た人に負け・残った人に勝ちが付く', async () => {
        const stats = new MemoryStatsStore();
        const game = { ...quickGame, leaveEffect: 'lose', result: () => { throw new Error('決着していないゲームの結果は読まない'); } };
        const server = createTestServer(game, { onMatchEnd: createMatchRecorder({ gameName: 'quick', definition: game, store: stats }) });
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        await b.send('leave');
        expect((await stats.get('あお')).games.quick).toMatchObject({ online: { plays: 1, wins: 1 }, vs: [{ name: 'みどり', wins: 1 }] });
        expect((await stats.get('みどり')).games.quick).toMatchObject({ online: { plays: 1, losses: 1 }, vs: [{ name: 'あお', losses: 1 }] });
    });
});
