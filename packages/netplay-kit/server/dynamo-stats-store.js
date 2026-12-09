/**
 * 利用者ごとの記録の DynamoDB の保存先（形は stats.js の MemoryStatsStore と同じ）
 * 1つのテーブル（pk だけ）に、次の2つを入れる
 *   USER#<名前のキー>   利用者ごとの数とお気に入り（stats.js の「保存の形」）。消えない
 *   RESULT#<記録の id>  数えた記録の印。同じ記録を2回数えないため（端末の送り直し・オンラインの保存のやり直し）。expiresAt で消える
 * 印を置くことと数を足すことを1つのトランザクションにする（印がもうあれば、何も足さない）
 *
 * 遊んだ履歴（1.20.0〜。play-history.js）：historyTableName を渡すと、数を足せたあと（＝初めて受け付けた記録だけ）に、
 * 利用者ごとに1件を別のテーブル（pk・sk）に Put する。トランザクションには入れない（履歴のテーブルが使えなくても、数は失わない）。
 * 書けなければログに1行残して先に進む（送り直しでは数が重ならないので、その1件は履歴に残らない）
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, ScanCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { favoritesFromItem, groupByUser, lastPlayedAttribute, nameKey, normalizeName, onlineTotalsFromItems, statsFromItem } from './stats.js';
import { encodeCursor, historyEntry, historyItemsOf, sortKeyRange, summarize } from './play-history.js';

const RESULT_TTL_SECONDS = 90 * 24 * 60 * 60; // 印を残す長さ（端末の未送信の記録が、これより長く残ることはない）
const ONLINE_SCAN_MAX_PAGES = 20; // みんなのオンラインの数を集めるときに読む Scan の回数の上限（1回 1MB まで。数千人ぶん。超えたら partial）
const SUMMARY_MAX_PAGES = 50; // 期間ごとの回数を数えるときに読む Query の回数の上限（1回 1MB まで。数十万件ぶん）

export class DynamoStatsStore {
    constructor(tableName, client = DynamoDBDocumentClient.from(new DynamoDBClient({})), {
        historyTableName = null, log = (entry) => console.log(JSON.stringify(entry))
    } = {}) {
        this.tableName = tableName;
        this.client = client;
        this.historyTableName = historyTableName || null;
        this.log = log;
    }

    // 同じ id の記録は2回目から数えない。数えたら true
    async record(record) {
        const users = groupByUser(record);
        if (users.length === 0) return false;
        const at = record.at ?? Date.now();
        const items = [
            {
                Put: {
                    TableName: this.tableName,
                    Item: { pk: `RESULT#${record.id}`, game: record.game, at, expiresAt: Math.floor(at / 1000) + RESULT_TTL_SECONDS },
                    ConditionExpression: 'attribute_not_exists(pk)'
                }
            },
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
            // 印がもうある（数え済み）なら、トランザクションの1つめが条件で断られる
            const reasons = error.CancellationReasons ?? [];
            if (error.name === 'TransactionCanceledException' && reasons[0]?.Code === 'ConditionalCheckFailed') return false;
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
}
