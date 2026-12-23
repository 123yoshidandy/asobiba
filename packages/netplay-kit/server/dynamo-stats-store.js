/**
 * 利用者ごとの記録の DynamoDB の保存先（形は stats.js の MemoryStatsStore と同じ）
 * 1つのテーブル（pk だけ）に、次の2つを入れる
 *   USER#<名前のキー>   利用者ごとの数とお気に入り（stats.js の「保存の形」）。消えない
 *   RESULT#<記録の id>  数えた記録の印。同じ記録を2回数えないため（端末の送り直し・オンラインの保存のやり直し）。expiresAt で消える
 * 印を置くことと数を足すことを1つのトランザクションにする（印がもうあれば、何も足さない）
 * 印の置き場（1.28.0〜）：resultTableName を渡すと、印はそのテーブル（pk。expiresAt で消える）に置く。順位の Scan が印を読まないようにするため。
 *   前に記録のテーブルに置いた印（90日で消える）も、同じトランザクションで「ないこと」を確かめるので、移す作業は要らない。渡さなければ記録のテーブルに置く
 *
 * 遊んだ履歴（1.20.0〜。play-history.js）：historyTableName を渡すと、数を足せたあと（＝初めて受け付けた記録だけ）に、
 * 利用者ごとに1件を別のテーブル（pk・sk）に Put する。トランザクションには入れない（履歴のテーブルが使えなくても、数は失わない）。
 * 書けなければログに1行残して先に進む（送り直しでは数が重ならないので、その1件は履歴に残らない）
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { BatchWriteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, ScanCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import {
    favoritesFromItem, groupByUser, lastPlayedAttribute, MOVED_TTL_SECONDS, nameKey, normalizeName, onlineTotalsFromItems, RENAME_BUDGET_MS, RENAME_HISTORY_BATCH,
    statsFromItem
} from './stats.js';
import { claimRateInput } from './rate-limit.js';
import { encodeCursor, historyEntry, historyItemsOf, sortKeyRange, summarize } from './play-history.js';

const RESULT_TTL_SECONDS = 90 * 24 * 60 * 60; // 印を残す長さ（端末の未送信の記録が、これより長く残ることはない）
const ONLINE_SCAN_MAX_PAGES = 20; // みんなのオンラインの数を集めるときに読む Scan の回数の上限（1回 1MB まで。数千人ぶん。超えたら partial）
const SUMMARY_MAX_PAGES = 50; // 期間ごとの回数を数えるときに読む Query の回数の上限（1回 1MB まで。数十万件ぶん）

export class DynamoStatsStore {
    constructor(tableName, client = DynamoDBDocumentClient.from(new DynamoDBClient({})), {
        historyTableName = null, resultTableName = null, log = (entry) => console.log(JSON.stringify(entry))
    } = {}) {
        this.tableName = tableName;
        this.client = client;
        this.historyTableName = historyTableName || null;
        this.resultTableName = resultTableName || null;
        this.log = log;
    }

    // 同じ id の記録は2回目から数えない。数えたら true
    async record(record) {
        const users = groupByUser(record);
        if (users.length === 0) return false;
        const at = record.at ?? Date.now();
        const marker = { pk: `RESULT#${record.id}` };
        const marks = [{
            Put: {
                TableName: this.resultTableName ?? this.tableName,
                Item: { ...marker, game: record.game, at, expiresAt: Math.floor(at / 1000) + RESULT_TTL_SECONDS },
                ConditionExpression: 'attribute_not_exists(pk)'
            }
        }];
        if (this.resultTableName) marks.push({ ConditionCheck: { TableName: this.tableName, Key: marker, ConditionExpression: 'attribute_not_exists(pk)' } });
        const items = [
            ...marks,
            ...users.map(({ key, name, counters }) => {
                // 最後に遊んだ時刻（t|<ゲーム>）は、受け付けた時刻で置き換える。at はサーバーの時計の「いま」なので、
                // 後から受け付けたものほど新しい（更新式では大きいほうを選べないため、置き換えで「いちばん新しい」とみなす）
                const names = { '#name': 'name', '#updatedAt': 'updatedAt', '#last': lastPlayedAttribute(record.game) };
                const values = { ':name': name, ':at': at };
                const adds = Object.entries(counters).map(([counter, count], index) => {
                    names[`#c${index}`] = counter;
                    values[`:c${index}`] = count;
                    return `#c${index} :c${index}`;
                });
                return {
                    Update: {
                        TableName: this.tableName,
                        Key: { pk: `USER#${key}` },
                        UpdateExpression: `SET #name = :name, #updatedAt = :at, #last = :at ADD ${adds.join(', ')}`,
                        ExpressionAttributeNames: names,
                        ExpressionAttributeValues: values
                    }
                };
            })
        ];
        try {
            await this.client.send(new TransactWriteCommand({ TransactItems: items }));
        } catch (error) {
            // 印がもうある（数え済み）なら、トランザクションの印の項目（先頭の marks）が条件で断られる
            const reasons = (error.CancellationReasons ?? []).slice(0, marks.length);
            if (error.name === 'TransactionCanceledException' && reasons.some(reason => reason?.Code === 'ConditionalCheckFailed')) return false;
            throw error;
        }
        await this.writeHistory(record);
        return true;
    }

    // 遊んだ履歴を、利用者ごとに1件書く（同じ sk がもうあれば書かない）。失敗しても投げない
    async writeHistory(record) {
        if (!this.historyTableName) return;
        const results = await Promise.allSettled(historyItemsOf(record).map(({ key, item }) => this.client.send(new PutCommand({
            TableName: this.historyTableName,
            Item: { pk: `USER#${key}`, ...item },
            ConditionExpression: 'attribute_not_exists(pk)'
        }))));
        for (const result of results) {
            if (result.status === 'fulfilled' || result.reason?.name === 'ConditionalCheckFailedException') continue;
            this.log({ event: 'history_failed', id: record.id, game: record.game, error: result.reason?.name, message: result.reason?.message });
        }
    }

    // 遊んだ履歴を新しい順に：{ name, items, cursor }（引数は play-history.js の parseHistoryQuery の形）
    async history({ name, from, to, limit, cursor }) {
        const key = nameKey(name);
        if (!key || !this.historyTableName) return { name: normalizeName(name), items: [], cursor: null };
        const { low, high } = sortKeyRange(from, to);
        const { Items = [], LastEvaluatedKey } = await this.client.send(new QueryCommand({
            TableName: this.historyTableName,
            KeyConditionExpression: 'pk = :pk AND sk BETWEEN :low AND :high',
            ExpressionAttributeValues: { ':pk': `USER#${key}`, ':low': low, ':high': high },
            ScanIndexForward: false,
            Limit: limit,
            ...(cursor ? { ExclusiveStartKey: { pk: `USER#${key}`, sk: cursor } } : {})
        }));
        // 続きがあるときだけ印を返す（ちょうど limit 件で終わったときは、次が空になることがある）
        return { name: normalizeName(name), items: Items.map(historyEntry), cursor: LastEvaluatedKey?.sk ? encodeCursor(LastEvaluatedKey.sk) : null };
    }

    // 遊んだ履歴の、期間ごと・ゲームごとの回数：{ name, by, periods }。時刻・ゲーム・補った印だけを読み、サーバーで数える
    async historySummary({ name, from, to, by, mode = null }) {
        const key = nameKey(name);
        if (!key || !this.historyTableName) return { name: normalizeName(name), by, periods: [] };
        const { low, high } = sortKeyRange(from, to);
        const items = [];
        let start;
        for (let page = 0; page < SUMMARY_MAX_PAGES; page++) {
            const { Items = [], LastEvaluatedKey } = await this.client.send(new QueryCommand({
                TableName: this.historyTableName,
                KeyConditionExpression: 'pk = :pk AND sk BETWEEN :low AND :high',
                ExpressionAttributeValues: { ':pk': `USER#${key}`, ':low': low, ':high': high },
                ProjectionExpression: '#at, #game, #backfilled, #mode',
                ExpressionAttributeNames: { '#at': 'at', '#game': 'game', '#backfilled': 'backfilled', '#mode': 'mode' },
                ...(start ? { ExclusiveStartKey: start } : {})
            }));
            items.push(...Items);
            start = LastEvaluatedKey;
            if (!start) break;
        }
        return { name: normalizeName(name), by, periods: summarize(items, by, mode) };
    }

    // みんなのオンラインの数（GET /stats/online）：利用者の項目（USER#）を Scan で読み、オンラインの数だけ残す
    // { users: onlineTotalsFromItems の形, partial }。partial は、ページの上限で読み切れなかったとき（呼び出す側が60秒ほど覚える）
    async onlineTotals() {
        const items = [];
        let start;
        let partial = false;
        for (let page = 0; ; page++) {
            if (page >= ONLINE_SCAN_MAX_PAGES) { partial = true; break; }
            const { Items = [], LastEvaluatedKey } = await this.client.send(new ScanCommand({
                TableName: this.tableName,
                FilterExpression: 'begins_with(pk, :user)',
                ExpressionAttributeValues: { ':user': 'USER#' },
                ...(start ? { ExclusiveStartKey: start } : {})
            }));
            items.push(...Items);
            start = LastEvaluatedKey;
            if (!start) break;
        }
        return { users: onlineTotalsFromItems(items), partial };
    }

    async get(name) {
        const key = nameKey(name);
        if (!key) return statsFromItem(null, normalizeName(name));
        const { Item } = await this.client.send(new GetCommand({ TableName: this.tableName, Key: { pk: `USER#${key}` } }));
        return statsFromItem(Item, normalizeName(name));
    }

    // お気に入り：{ name, games: [ゲーム…] }
    async getFavorites(name) {
        const key = nameKey(name);
        if (!key) return { name: normalizeName(name), games: [] };
        const { Item } = await this.client.send(new GetCommand({
            TableName: this.tableName, Key: { pk: `USER#${key}` }, ProjectionExpression: '#favorites', ExpressionAttributeNames: { '#favorites': 'favorites' }
        }));
        return { name: normalizeName(name), games: favoritesFromItem(Item) };
    }

    // お気に入りを丸ごと置き換える（games は normalizeFavorites で揃えたもの）。数には触らない
    async setFavorites(name, games) {
        const key = nameKey(name);
        if (!key) return;
        await this.client.send(new UpdateCommand({
            TableName: this.tableName,
            Key: { pk: `USER#${key}` },
            UpdateExpression: 'SET #favorites = :games, #name = if_not_exists(#name, :name)',
            ExpressionAttributeNames: { '#favorites': 'favorites', '#name': 'name' },
            ExpressionAttributeValues: { ':games': [...games], ':name': normalizeName(name) }
        }));
    }

    // その期間の数を1つ足す。上限なら足さず false（rate-limit.js。数える項目は RATE#<日>#<IP の印>。expiresAt の TTL で消える）
    async claimRate(pk, limit, expiresAt) {
        try {
            await this.client.send(new UpdateCommand(claimRateInput(this.tableName, pk, limit, expiresAt)));
            return true;
        } catch (error) {
            if (error.name === 'ConditionalCheckFailedException') return false;
            throw error;
        }
    }

    // 名前を変えて、記録を新しい名前へ移す（返り値は stats.js の「名前の変更」の形。設計は docs の aws 設計メモ）
    //   本体（USER#）：1回の TransactWrite で、新名への Put（なければだけ）・旧名の Delete（読んだあとに増えていなければだけ）・30日の写し MOVED#<旧キー>
    //   履歴：旧 pk の項目を、25件ずつ新 pk へ Put → 旧を Delete。budgetMs を超えたら done: false（呼び直すと続きから進む）
    async renameUser(from, to, { budgetMs = RENAME_BUDGET_MS, now = Date.now } = {}) {
        const fromKey = nameKey(from);
        const toKey = nameKey(to);
        if (!fromKey || !toKey) return { status: 'invalid' };
        const name = normalizeName(to);
        const started = now();
        const read = async (key) => (await this.client.send(new GetCommand({ TableName: this.tableName, Key: { pk: `USER#${key}` }, ConsistentRead: true }))).Item;
        if (fromKey === toKey) { // 大文字・小文字だけの違い：表示名だけ変える
            const old = await read(fromKey);
            if (!old) return { status: 'ok', name, done: true, moved: false };
            await this.client.send(new UpdateCommand({
                TableName: this.tableName, Key: { pk: `USER#${fromKey}` }, UpdateExpression: 'SET #name = :name',
                ConditionExpression: 'attribute_exists(pk)', ExpressionAttributeNames: { '#name': 'name' }, ExpressionAttributeValues: { ':name': name }
            }));
            return { status: 'ok', name, done: true, moved: true };
        }
        let moved = false;
        for (let attempt = 0; ; attempt++) {
            const old = await read(fromKey);
            if (!old) break;
            if (attempt >= 3) throw new Error('名前の変更が、ほかの記録と重なって終わりませんでした');
            const { pk, ...body } = old;
            const sameTime = old.updatedAt === undefined ? 'attribute_not_exists(#updatedAt)' : '#updatedAt = :updatedAt';
            try {
                await this.client.send(new TransactWriteCommand({
                    TransactItems: [
                        { Put: { TableName: this.tableName, Item: { ...body, pk: `USER#${toKey}`, name, movedFrom: fromKey }, ConditionExpression: 'attribute_not_exists(pk)' } },
                        {
                            Delete: {
                                TableName: this.tableName, Key: { pk },
                                ConditionExpression: sameTime, ExpressionAttributeNames: { '#updatedAt': 'updatedAt' },
                                ...(old.updatedAt === undefined ? {} : { ExpressionAttributeValues: { ':updatedAt': old.updatedAt } })
                            }
                        },
                        { Put: { TableName: this.tableName, Item: { ...body, pk: `MOVED#${fromKey}`, expiresAt: Math.floor(now() / 1000) + MOVED_TTL_SECONDS } } }
                    ]
                }));
                moved = true;
                break;
            } catch (error) {
                if (error.name !== 'TransactionCanceledException') throw error;
                const reasons = error.CancellationReasons ?? [];
                if (reasons[0]?.Code === 'ConditionalCheckFailed') return { status: 'exists' };
                if (reasons[1]?.Code !== 'ConditionalCheckFailed') throw error;
                // 読んだあとに旧名の記録が増えた：読み直してやり直す
            }
        }
        if (!moved) {
            const fresh = await read(toKey);
            if (fresh?.movedFrom !== fromKey) return { status: 'none', name, done: true, moved: false };
        }
        return { status: 'ok', name, done: await this.moveHistory(fromKey, toKey, { budgetMs, started, now }), moved: true };
    }

    // 履歴を旧 pk から新 pk へ付け替える。移し終えたら true、時間切れなら false。sk は同じ記録なら同じなので、やり直しても重ならない
    async moveHistory(fromKey, toKey, { budgetMs, started, now }) {
        if (!this.historyTableName) return true;
        const write = async (requests) => {
            let pending = requests;
            for (let round = 0; pending.length > 0; round++) {
                if (round >= 5) throw new Error('履歴の付け替えが終わりませんでした');
                const { UnprocessedItems } = await this.client.send(new BatchWriteCommand({ RequestItems: { [this.historyTableName]: pending } }));
                pending = UnprocessedItems?.[this.historyTableName] ?? [];
            }
        };
        for (;;) {
            const { Items = [], LastEvaluatedKey } = await this.client.send(new QueryCommand({
                TableName: this.historyTableName,
                KeyConditionExpression: 'pk = :pk',
                ExpressionAttributeValues: { ':pk': `USER#${fromKey}` },
                ConsistentRead: true,
                Limit: RENAME_HISTORY_BATCH
            }));
            if (Items.length === 0) return true;
            // 先に新しい側へ書き、全部書けてから旧い側を消す（途中で落ちても、どちらかに残る）
            await write(Items.map((item) => ({ PutRequest: { Item: { ...item, pk: `USER#${toKey}` } } })));
            await write(Items.map(({ pk, sk }) => ({ DeleteRequest: { Key: { pk, sk } } })));
            if (!LastEvaluatedKey && Items.length < RENAME_HISTORY_BATCH) return true;
            if (now() - started >= budgetMs) return false;
        }
    }
}
