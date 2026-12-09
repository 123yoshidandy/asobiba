import { describe, it, expect, vi } from 'vitest';
import { MemoryStatsStore, matchRecord, onlineTotalsFromItems, rankOnline } from '../server/stats.js';
import { createStatsHandler } from '../server/stats-handler.js';
import { parseHistoryQuery, summarize } from '../server/play-history.js';

vi.mock('@aws-sdk/client-dynamodb', () => ({ DynamoDBClient: class {} }));
vi.mock('@aws-sdk/lib-dynamodb', () => {
    const command = (name) => class { constructor(input) { this.name = name; this.input = input; } };
    return {
        DynamoDBDocumentClient: { from: () => null }, GetCommand: command('Get'), TransactWriteCommand: command('TransactWrite'),
        UpdateCommand: command('Update'), PutCommand: command('Put'), QueryCommand: command('Query'), ScanCommand: command('Scan')
    };
});
const { DynamoStatsStore } = await import('../server/dynamo-stats-store.js');

const call = (handler, path, query) => handler({ rawPath: path, queryStringParameters: query, requestContext: { http: { method: 'GET' } } });
const json = async (promise) => {
    const response = await promise;
    return { status: response.statusCode, headers: response.headers, body: response.body ? JSON.parse(response.body) : null };
};
const room = (players) => ({ code: '1234', createdAt: 5, matchId: 1, players });
const human = (name) => ({ name, isCPU: false });
const NOW = Date.UTC(2026, 11, 7, 3, 0, 0);

// あお・みどりが azul で対戦（あおの勝ち）、あお・みどりが chess で対戦（みどりの勝ち）、あおは CPU 戦（オフライン）も1回
async function seeded() {
    const store = new MemoryStatsStore();
    let id = 0;
    const online = (game, ranks) => store.record(matchRecord({ gameName: game, now: NOW + id, room: { ...room([human('あお'), human('みどり')]), matchId: ++id }, result: { ranks } }));
    await online('azul', [1, 2]);
    await online('azul', [1, 2]);
    await online('chess', [2, 1]);
    await store.record({ id: 'local:azul:あお:000001', game: 'azul', at: NOW, entries: [{ name: 'あお', outcome: 'win', online: false, vs: [] }] });
    return store;
}

describe('オンラインの順位（rankOnline）', () => {
    it('オンラインの数だけを集め、オフラインだけの人・名前のない項目は入れない（メールなど名前と数以外は持たない）', () => {
        const users = onlineTotalsFromItems([
            { pk: 'USER#a', name: 'あお', email: 'secret@example.com', 'on|azul|p': 3, 'on|azul|w': 2, 'on|azul|l': 1, 'off|azul|p': 9, 'v|azul|h|みどり|p': 3 },
            { pk: 'USER#b', name: 'ひとり', 'off|azul|p': 4, 'off|azul|w': 4 },
            { pk: 'USER#c', 'on|azul|p': 1 }
        ]);
        expect(users).toEqual([{ name: 'あお', games: { azul: { plays: 3, wins: 2, losses: 1, draws: 0 } } }]);
    });

    it('勝ちの多い順（同じなら負けの少ない順、名前の順）。ゲームを絞れて、人数は limit まで', () => {
        const totals = [
            { name: 'う', games: { azul: { plays: 2, wins: 1, losses: 1, draws: 0 }, chess: { plays: 2, wins: 2, losses: 0, draws: 0 } } },
            { name: 'あ', games: { azul: { plays: 3, wins: 3, losses: 0, draws: 0 } } },
            { name: 'い', games: { chess: { plays: 1, wins: 0, losses: 1, draws: 0 } } }
        ];
        expect(rankOnline(totals).users.map((u) => [u.name, u.wins])).toEqual([['あ', 3], ['う', 3], ['い', 0]]);
        expect(rankOnline(totals, { game: 'azul' }).users.map((u) => u.name)).toEqual(['あ', 'う']);
        expect(rankOnline(totals, { game: 'chess', limit: 1 })).toMatchObject({ game: 'chess', total: 2, users: [{ name: 'う', plays: 2, wins: 2 }] });
        expect(rankOnline(totals, { game: 'nothing' }).users).toEqual([]);
    });
});

describe('GET /stats/online', () => {
    it('ログインに関係なく（名前なしで）、全ゲームの合計とゲームごとの順位を返す。60秒は Cache-Control・集計とも覚える', async () => {
        const store = await seeded();
        const spy = vi.spyOn(store, 'onlineTotals');
        let now = NOW;
        const handler = createStatsHandler({ store, now: () => now });
        const all = await json(call(handler, '/stats/online'));
        expect(all.status).toBe(200);
        expect(all.headers['Cache-Control']).toBe('public, max-age=60');
        expect(all.body).toMatchObject({ game: null, total: 2, partial: false, at: NOW });
        // あお：azul 2勝・chess 1敗。オフラインの1勝は入らない
        expect(all.body.users).toEqual([
            { name: 'あお', plays: 3, wins: 2, losses: 1, draws: 0 },
            { name: 'みどり', plays: 3, wins: 1, losses: 2, draws: 0 }
        ]);
        const chess = await json(call(handler, '/stats/online', { game: 'chess', limit: '1' }));
        expect(chess.body.users).toEqual([{ name: 'みどり', plays: 1, wins: 1, losses: 0, draws: 0 }]);
        expect(chess.body.total).toBe(2);
        expect(spy).toHaveBeenCalledTimes(1); // ゲームを変えても読み直さない
        await store.record(matchRecord({ gameName: 'azul', now, room: { ...room([human('みどり'), human('あお')]), matchId: 99 }, result: { ranks: [1, 2] } }));
        now += 59_000;
        expect((await json(call(handler, '/stats/online'))).body.users[0].wins).toBe(2); // まだ覚えている
        now += 2_000;
        expect((await json(call(handler, '/stats/online'))).body.users.map((u) => [u.name, u.wins])).toEqual([['あお', 2], ['みどり', 2]]); // 60秒たって読み直した
        expect(spy).toHaveBeenCalledTimes(2);
    });

    it('形の違う問い合わせは 400。保存先が onlineTotals を持たなければ 404', async () => {
        const handler = createStatsHandler({ store: new MemoryStatsStore() });
        expect((await json(call(handler, '/stats/online', { game: 'Bad Name' }))).status).toBe(400);
        expect((await json(call(handler, '/stats/online', { limit: '0' }))).status).toBe(400);
        expect((await json(call(handler, '/stats/online', { limit: '101' }))).status).toBe(400);
        expect((await json(call(handler, '/stats/online', { limit: 'x' }))).status).toBe(400);
        const old = createStatsHandler({ store: { get: async () => ({}) } });
        expect((await json(call(old, '/stats/online'))).status).toBe(404);
    });
});

describe('DynamoStatsStore の onlineTotals', () => {
    it('USER# の項目だけを Scan し、続きがあれば読み進め、ページの上限で止めて partial にする', async () => {
        const sent = [];
        const pages = [
            { Items: [{ pk: 'USER#a', name: 'あお', 'on|azul|p': 1, 'on|azul|w': 1 }], LastEvaluatedKey: { pk: 'USER#a' } },
            { Items: [{ pk: 'USER#b', name: 'みどり', 'on|azul|p': 1, 'on|azul|l': 1 }] }
        ];
        const client = { async send(command) { sent.push(command); return pages.shift(); } };
        const result = await new DynamoStatsStore('stats', client).onlineTotals();
        expect(result.partial).toBe(false);
        expect(result.users.map((u) => u.name)).toEqual(['あお', 'みどり']);
        expect(sent.map((c) => c.name)).toEqual(['Scan', 'Scan']);
        expect(sent[0].input).toMatchObject({ TableName: 'stats', FilterExpression: 'begins_with(pk, :user)', ExpressionAttributeValues: { ':user': 'USER#' } });
        expect(sent[1].input.ExclusiveStartKey).toEqual({ pk: 'USER#a' });

        let calls = 0;
        const endless = { async send() { calls += 1; return { Items: [], LastEvaluatedKey: { pk: 'x' } }; } };
        const partial = await new DynamoStatsStore('stats', endless).onlineTotals();
        expect(partial).toEqual({ users: [], partial: true });
        expect(calls).toBe(20);
    });
});

describe('履歴のまとめの mode', () => {
    it('summary の mode は online・offline だけ。省けば両方', () => {
        expect(parseHistoryQuery({ name: 'あお', by: 'day', mode: 'online' }, { summary: true })).toMatchObject({ mode: 'online' });
        expect(parseHistoryQuery({ name: 'あお' }, { summary: true }).mode).toBe(null);
        expect(parseHistoryQuery({ name: 'あお', mode: 'cpu' }, { summary: true })).toBe('mode は online か offline です');
    });

    it('mode を渡すと、そのモードの分だけ数える（mode のない古い項目はオフライン扱い）', () => {
        const at = NOW;
        const items = [{ at, game: 'azul', mode: 'online' }, { at, game: 'azul', mode: 'offline' }, { at, game: 'chess' }];
        expect(summarize(items, 'month')[0].total).toBe(3);
        expect(summarize(items, 'month', 'online')[0]).toMatchObject({ total: 1, games: { azul: 1 } });
        expect(summarize(items, 'month', 'offline')[0].total).toBe(2);
    });
});
