import { describe, it, expect, vi } from 'vitest';
import {
    historyItemsOf, historySortKey, timeKey, shortId, parseHistoryQuery, decodeCursor, encodeCursor, sortKeyRange,
    periodOf, summarize, pageOf, historyEntry
} from '../server/play-history.js';
import { MemoryStatsStore, matchRecord, createMatchRecorder } from '../server/stats.js';
import { createStatsHandler, localRecord } from '../server/stats-handler.js';

vi.mock('@aws-sdk/client-dynamodb', () => ({ DynamoDBClient: class {} }));
vi.mock('@aws-sdk/lib-dynamodb', () => {
    const command = (name) => class { constructor(input) { this.name = name; this.input = input; } };
    return {
        DynamoDBDocumentClient: { from: () => null }, GetCommand: command('Get'), TransactWriteCommand: command('TransactWrite'),
        UpdateCommand: command('Update'), PutCommand: command('Put'), QueryCommand: command('Query')
    };
});
const { DynamoStatsStore } = await import('../server/dynamo-stats-store.js');

const room = (players, extra = {}) => ({ code: '1234', createdAt: 5, matchId: 1, players, ...extra });
const human = (name) => ({ name, isCPU: false });
const cpu = (name) => ({ name, isCPU: true });
const call = (handler, method, path, { query, body } = {}) => handler({
    rawPath: path, queryStringParameters: query, requestContext: { http: { method } },
    body: body === undefined ? undefined : JSON.stringify(body)
});
const json = async (promise) => {
    const response = await promise;
    return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
};
// 2026-12-07 12:00 JST
const NOON = Date.UTC(2026, 11, 7, 3, 0, 0);

describe('履歴の項目（historyItemsOf）', () => {
    it('オンライン：人の席ごとに1件。人の相手の名前・席と CPU の数・結果を持ち、sk は時刻#ゲーム#短い id', () => {
        const record = matchRecord({ gameName: 'azul', now: NOON, room: room([human('あお'), human('みどり'), cpu('C')]), result: { ranks: [1, 2, 3] } });
        const items = historyItemsOf(record);
        expect(items.map((u) => u.key)).toEqual(['あお', 'みどり']);
        expect(items[0].item).toEqual({
            sk: `${timeKey(NOON)}#azul#${shortId(record.id)}`, at: NOON, game: 'azul', mode: 'online', outcome: 'win',
            opponents: ['みどり'], players: 3, cpus: 1, rid: record.id
        });
        expect(items[1].item).toMatchObject({ outcome: 'loss', opponents: ['あお'] });
        expect(items[0].item.sk).toMatch(/^\d{13}#azul#[0-9a-f]{10}$/);
    });

    it('協力のゲームは coop の印を付ける（相手はいない）。同じ人が2席にいても1件', () => {
        const coop = matchRecord({ gameName: 'pandemic', now: 1, room: room([human('A'), human('B')]), result: { coop: true, won: true } });
        expect(historyItemsOf(coop).map((u) => u.item)).toMatchObject([{ coop: true, outcome: 'win', opponents: [] }, { coop: true, outcome: 'win' }]);
        const twice = matchRecord({ gameName: 'azul', now: 1, room: room([human('A'), human('a')]), result: { ranks: [1, 2] } });
        expect(historyItemsOf(twice)).toHaveLength(1);
    });

    it('ローカル：オフラインで相手はなし。本文の players・cpus（任意）を残し、形が違えば読み捨てる', () => {
        const plain = localRecord({ id: 'seed-1', name: 'あお', game: 'azul', outcome: 'draw' }, NOON);
        expect(historyItemsOf(plain)[0].item).toEqual({
            sk: historySortKey(NOON, 'azul', 'local:azul:あお:seed-1'), at: NOON, game: 'azul', mode: 'offline', outcome: 'draw', opponents: [], rid: 'local:azul:あお:seed-1'
        });
        const seats = localRecord({ id: 'seed-1', name: 'あお', game: 'azul', outcome: 'win', players: 3, cpus: 2 }, NOON);
        expect(historyItemsOf(seats)[0].item).toMatchObject({ players: 3, cpus: 2 });
        const bad = localRecord({ id: 'seed-1', name: 'あお', game: 'azul', outcome: 'win', players: 'x', cpus: 99 }, NOON);
        expect(bad).not.toHaveProperty('players');
        expect(bad).not.toHaveProperty('cpus');
    });

    it('返す形は pk・rid を持たず、補った記録の印は残す', () => {
        expect(historyEntry({ pk: 'USER#a', sk: 'x', rid: 'r', at: 3, game: 'azul', mode: 'offline', outcome: 'oops', opponents: ['b'], cpus: 1, backfilled: true }))
            .toEqual({ at: 3, game: 'azul', mode: 'offline', outcome: null, opponents: ['b'], cpus: 1, backfilled: true });
    });
});

describe('問い合わせの確かめ（parseHistoryQuery）', () => {
    it('名前は必須。期間・件数・続きの印の形を確かめる', () => {
        expect(parseHistoryQuery({})).toBe('名前がありません');
        expect(parseHistoryQuery({ name: 'あお' })).toEqual({ name: 'あお', from: 0, to: 9_999_999_999_999, limit: 50, cursor: null });
        expect(parseHistoryQuery({ name: 'あお', from: '10', to: '20', limit: '5' })).toMatchObject({ from: 10, to: 20, limit: 5 });
        expect(parseHistoryQuery({ name: 'あお', from: '-1' })).toBe('期間の形が違います');
        expect(parseHistoryQuery({ name: 'あお', from: '1.5' })).toBe('期間の形が違います');
        expect(parseHistoryQuery({ name: 'あお', from: '20', to: '10' })).toBe('期間の始めが終わりより後です');
        expect(parseHistoryQuery({ name: 'あお', limit: '0' })).toMatch(/^limit は/);
        expect(parseHistoryQuery({ name: 'あお', limit: '201' })).toMatch(/^limit は/);
        expect(parseHistoryQuery({ name: 'あお', limit: 'abc' })).toBe('limit の形が違います');
        expect(parseHistoryQuery({ name: 'あお', cursor: 'not a cursor!' })).toBe('cursor の形が違います');
        expect(parseHistoryQuery({ name: 'あお', cursor: encodeCursor('USER#x') })).toBe('cursor の形が違います');
        const sk = historySortKey(5, 'azul', 'id');
        expect(parseHistoryQuery({ name: 'あお', cursor: encodeCursor(sk) }).cursor).toBe(sk);
        expect(decodeCursor(encodeCursor(sk))).toBe(sk);
    });

    it('まとめは by が month か day（省けば month）', () => {
        expect(parseHistoryQuery({ name: 'あお' }, { summary: true })).toEqual({ name: 'あお', from: 0, to: 9_999_999_999_999, by: 'month', mode: null });
        expect(parseHistoryQuery({ name: 'あお', by: 'day' }, { summary: true }).by).toBe('day');
        expect(parseHistoryQuery({ name: 'あお', by: 'week' }, { summary: true })).toBe('by は month か day です');
    });

    it('期間の両端を含む sk の範囲', () => {
        const { low, high } = sortKeyRange(10, 20);
        expect(historySortKey(10, 'a', 'x') >= low).toBe(true);
        expect(historySortKey(20, 'zz-z', 'x') <= high).toBe(true);
        expect(historySortKey(21, 'a', 'x') <= high).toBe(false);
        expect(historySortKey(9, 'zzz', 'x') >= low).toBe(false);
    });
});

describe('期間ごとのまとめ（summarize）', () => {
    it('日本時間で月・日に分け、ゲームごとの回数と補った数を、新しい期間から返す', () => {
        const lateNight = Date.UTC(2026, 10, 30, 15, 30); // 12/1 0:30 JST
        expect(periodOf(lateNight, 'month')).toBe('2026-12');
        expect(periodOf(lateNight, 'day')).toBe('2026-12-01');
        const items = [
            { at: lateNight, game: 'azul' }, { at: NOON, game: 'azul' }, { at: NOON, game: 'chess', backfilled: true },
            { at: Date.UTC(2026, 10, 30, 14, 0), game: 'azul' }, // 11/30 23:00 JST
            { at: 'x', game: 'azul' }, { at: NOON, game: 'Bad Name' }
        ];
        expect(summarize(items, 'month')).toEqual([
            { period: '2026-12', total: 3, backfilled: 1, games: { azul: 2, chess: 1 } },
            { period: '2026-11', total: 1, backfilled: 0, games: { azul: 1 } }
        ]);
        expect(summarize(items, 'day').map((p) => [p.period, p.total])).toEqual([['2026-12-07', 2], ['2026-12-01', 1], ['2026-11-30', 1]]);
    });
});

describe('メモリの保存先と HTTP の入口', () => {
    const play = (handler, id, at, outcome = 'win') => call(handler, 'POST', '/results', { body: { id, name: 'あお', game: 'azul', outcome } });

    it('POST /results（オフライン）とオンライン対戦の終わりの両方で書き、同じ id の送り直しでは増えない', async () => {
        const store = new MemoryStatsStore();
        let now = NOON;
        const handler = createStatsHandler({ store, now: () => now });
        await play(handler, 'azul-000001', now);
        await play(handler, 'azul-000001', now); // 送り直し
        now += 1000;
        const recorder = createMatchRecorder({ gameName: 'azul', definition: {}, store, now: () => now });
        await recorder({ room: room([human('あお'), human('みどり')]), game: { winner: 1 } });
        await recorder({ room: room([human('あお'), human('みどり')]), game: { winner: 1 } }); // 同じ対戦
        const { status, body } = await json(call(handler, 'GET', '/history', { query: { name: 'あお' } }));
        expect(status).toBe(200);
        expect(body.items).toEqual([
            { at: NOON + 1000, game: 'azul', mode: 'online', outcome: 'loss', opponents: ['みどり'], players: 2, cpus: 0 },
            { at: NOON, game: 'azul', mode: 'offline', outcome: 'win', opponents: [] }
        ]);
        expect(body.cursor).toBeNull();
        const other = await json(call(handler, 'GET', '/history', { query: { name: 'みどり' } }));
        expect(other.body.items).toMatchObject([{ outcome: 'win', opponents: ['あお'] }]);
        // 数のほうも1回ずつ
        expect((await store.get('あお')).games.azul).toMatchObject({ online: { plays: 1 }, offline: { plays: 1 } });
    });

    it('新しい順に limit 件ずつ返し、cursor で続きを引く。期間で絞れる', async () => {
        const store = new MemoryStatsStore();
        let now = 1_000_000;
        const handler = createStatsHandler({ store, now: () => now });
        for (let i = 0; i < 5; i++) {
            now = 1_000_000 + i * 1000;
            await play(handler, `azul-00000${i}`, now);
        }
        const first = await json(call(handler, 'GET', '/history', { query: { name: 'あお', limit: '2' } }));
        expect(first.body.items.map((e) => e.at)).toEqual([1_004_000, 1_003_000]);
        const second = await json(call(handler, 'GET', '/history', { query: { name: 'あお', limit: '2', cursor: first.body.cursor } }));
        expect(second.body.items.map((e) => e.at)).toEqual([1_002_000, 1_001_000]);
        const last = await json(call(handler, 'GET', '/history', { query: { name: 'あお', limit: '2', cursor: second.body.cursor } }));
        expect(last.body).toMatchObject({ items: [{ at: 1_000_000 }], cursor: null });
        const ranged = await json(call(handler, 'GET', '/history', { query: { name: 'あお', from: '1001000', to: '1003000' } }));
        expect(ranged.body.items.map((e) => e.at)).toEqual([1_003_000, 1_002_000, 1_001_000]);
        const summary = await json(call(handler, 'GET', '/history/summary', { query: { name: 'あお', by: 'day' } }));
        expect(summary.body).toEqual({ name: 'あお', by: 'day', periods: [{ period: '1970-01-01', total: 5, backfilled: 0, games: { azul: 5 } }] });
    });

    it('形の違う問い合わせは 400。履歴を持たない保存先なら 404', async () => {
        const handler = createStatsHandler({ store: new MemoryStatsStore() });
        expect((await json(call(handler, 'GET', '/history', { query: {} }))).status).toBe(400);
        expect((await json(call(handler, 'GET', '/history', { query: { name: 'あお', limit: '999' } }))).status).toBe(400);
        expect((await json(call(handler, 'GET', '/history/summary', { query: { name: 'あお', by: 'year' } }))).status).toBe(400);
        const old = createStatsHandler({ store: { get: async () => ({}), record: async () => true } });
        expect((await json(call(old, 'GET', '/history', { query: { name: 'あお' } }))).status).toBe(404);
    });
});

describe('DynamoStatsStore の履歴', () => {
    const fakeClient = (reply = () => ({})) => {
        const sent = [];
        return { sent, async send(command) { sent.push(command); return reply(command); } };
    };
    const record = () => matchRecord({ gameName: 'azul', now: NOON, room: room([human('A'), human('B')]), result: { ranks: [1, 2] } });

    it('数を足したあとに、利用者ごとに1件を履歴のテーブルへ Put する（同じ sk があれば書かない）', async () => {
        const client = fakeClient();
        expect(await new DynamoStatsStore('stats', client, { historyTableName: 'history' }).record(record())).toBe(true);
        expect(client.sent.map((c) => c.name)).toEqual(['TransactWrite', 'Put', 'Put']);
        const put = client.sent[1].input;
        expect(put).toMatchObject({ TableName: 'history', ConditionExpression: 'attribute_not_exists(pk)', Item: { pk: 'USER#a', game: 'azul', mode: 'online', outcome: 'win', opponents: ['B'], at: NOON } });
        // 履歴のテーブルがなければ書かない（以前と同じ）
        const plain = fakeClient();
        await new DynamoStatsStore('stats', plain).record(record());
        expect(plain.sent.map((c) => c.name)).toEqual(['TransactWrite']);
    });

    it('数え済み（送り直し）なら履歴も書かない。履歴が書けなくても数は数えたことにし、ログに残す', async () => {
        const canceled = Object.assign(new Error('x'), { name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'ConditionalCheckFailed' }] });
        const dup = fakeClient(() => { throw canceled; });
        expect(await new DynamoStatsStore('stats', dup, { historyTableName: 'history' }).record(record())).toBe(false);
        expect(dup.sent.map((c) => c.name)).toEqual(['TransactWrite']);

        const log = vi.fn();
        const failing = fakeClient((command) => {
            if (command.name === 'Put') throw Object.assign(new Error('no table'), { name: 'ResourceNotFoundException' });
            return {};
        });
        expect(await new DynamoStatsStore('stats', failing, { historyTableName: 'history', log }).record(record())).toBe(true);
        expect(log).toHaveBeenCalledWith(expect.objectContaining({ event: 'history_failed', error: 'ResourceNotFoundException' }));
        // 同じ sk がもうある（Put の条件で断られた）のは失敗にしない
        const exists = vi.fn();
        const conditional = fakeClient((command) => {
            if (command.name === 'Put') throw Object.assign(new Error('exists'), { name: 'ConditionalCheckFailedException' });
            return {};
        });
        await new DynamoStatsStore('stats', conditional, { historyTableName: 'history', log: exists }).record(record());
        expect(exists).not.toHaveBeenCalled();
    });

    it('GET /history は新しい順の Query。続きの印は LastEvaluatedKey の sk', async () => {
        const sk = historySortKey(NOON, 'azul', 'r');
        const client = fakeClient(() => ({ Items: [{ pk: 'USER#a', sk, at: NOON, game: 'azul', mode: 'online', outcome: 'win', opponents: ['B'], rid: 'r' }], LastEvaluatedKey: { pk: 'USER#a', sk } }));
        const store = new DynamoStatsStore('stats', client, { historyTableName: 'history' });
        const page = await store.history({ name: 'A', from: 0, to: NOON, limit: 1, cursor: null });
        expect(page).toEqual({ name: 'A', items: [{ at: NOON, game: 'azul', mode: 'online', outcome: 'win', opponents: ['B'] }], cursor: encodeCursor(sk) });
        const input = client.sent[0].input;
        expect(input).toMatchObject({ TableName: 'history', ScanIndexForward: false, Limit: 1, KeyConditionExpression: 'pk = :pk AND sk BETWEEN :low AND :high' });
        expect(input.ExpressionAttributeValues[':pk']).toBe('USER#a');
        await store.history({ name: 'A', from: 0, to: NOON, limit: 1, cursor: sk });
        expect(client.sent[1].input.ExclusiveStartKey).toEqual({ pk: 'USER#a', sk });
    });

    it('まとめは、時刻・ゲーム・補った印だけを全ページ読んで数える', async () => {
        const pages = [
            { Items: [{ at: NOON, game: 'azul' }], LastEvaluatedKey: { pk: 'USER#a', sk: 'x' } },
            { Items: [{ at: NOON, game: 'chess', backfilled: true }] }
        ];
        const client = fakeClient(() => pages.shift());
        const summary = await new DynamoStatsStore('stats', client, { historyTableName: 'history' }).historySummary({ name: 'A', from: 0, to: NOON, by: 'month' });
        expect(summary).toEqual({ name: 'A', by: 'month', periods: [{ period: '2026-12', total: 2, backfilled: 1, games: { azul: 1, chess: 1 } }] });
        expect(client.sent[0].input.ProjectionExpression).toBe('#at, #game, #backfilled, #mode');
        expect(client.sent[1].input.ExclusiveStartKey).toEqual({ pk: 'USER#a', sk: 'x' });
    });

    it('メモリの保存先の並び（pageOf）は Query と同じく新しい順', () => {
        const items = [1, 3, 2].map((at) => ({ sk: historySortKey(at, 'azul', String(at)), at, game: 'azul', mode: 'offline', outcome: null, opponents: [] }));
        expect(pageOf(items, { from: 0, to: 10, limit: 2, cursor: null }).items.map((e) => e.at)).toEqual([3, 2]);
    });
});

describe('履歴のまとめの mode', () => {
    it('summary の mode は online・offline だけ。省けば両方', () => {
        expect(parseHistoryQuery({ name: 'あお', by: 'day', mode: 'online' }, { summary: true })).toMatchObject({ mode: 'online' });
        expect(parseHistoryQuery({ name: 'あお' }, { summary: true }).mode).toBe(null);
        expect(parseHistoryQuery({ name: 'あお', mode: 'cpu' }, { summary: true })).toBe('mode は online か offline です');
    });

    it('mode を渡すと、そのモードの分だけ数える（mode のない古い項目はオフライン扱い）', () => {
        const at = Date.UTC(2026, 11, 7, 3, 0, 0);
        const items = [{ at, game: 'azul', mode: 'online' }, { at, game: 'azul', mode: 'offline' }, { at, game: 'chess' }];
        expect(summarize(items, 'month')[0].total).toBe(3);
        expect(summarize(items, 'month', 'online')[0]).toMatchObject({ total: 1, games: { azul: 1 } });
        expect(summarize(items, 'month', 'offline')[0].total).toBe(2);
    });
});
