/**
 * 共有図鑑（dex.js）の DynamoDB の保存先。テーブル DexTable（pk だけ。expiresAt で消える）
 *   DEX#<合言葉（3桁）>         図鑑。{ code, createdAt, updatedAt, expiresAt, rev, plays, importKey, e: { 番号: [回答者名, 時刻, 置いた時刻?] } }
 *                               rev は書き込みのたびに1つ増える版、plays はふつうの答えの数（0 の間だけ取り込める）
 *   DEXRATE#w#<時>#<IPの印>     その時間の書き込みの数（答え・取り込みの塊）
 *   DEXRATE#wc#<時>#<合言葉>   その時間のその合言葉への書き込みの数（IP を替えても数える）
 *   DEXRATE#c#<日>#<IPの印>     その日に作った図鑑の数（全体は DEXRATE#c#<日>#all）
 * 先着勝ちは、答えの番号がまだないことを条件にした1回の更新で決まる（同時に答えても、後の更新は条件で落ちる）
 */

import { DynamoDBClient, ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { dexPk } from './dex.js';

const isConditionFailed = error => error instanceof ConditionalCheckFailedException || error?.name === 'ConditionalCheckFailedException';

// 答えを1つ置く更新。番号の答えがまだなく、図鑑があるときだけ
export function answerUpdate(tableName, code, no, value, { at, expiresAt }) {
    return {
        TableName: tableName,
        Key: { pk: dexPk(code) },
        UpdateExpression: 'SET #e.#no = :v, #u = :at, #x = :exp ADD #r :one, #p :one',
        ConditionExpression: 'attribute_exists(pk) AND attribute_not_exists(#e.#no)',
        ExpressionAttributeNames: { '#e': 'e', '#no': String(no), '#u': 'updatedAt', '#x': 'expiresAt', '#r': 'rev', '#p': 'plays' },
        ExpressionAttributeValues: { ':v': value, ':at': at, ':exp': expiresAt, ':one': 1 }
    };
}

// 取り込んだ答えをまとめて置く更新。読んだ版のままで、鍵が合い、ふつうの答えがないときだけ
// 式の長さは 4KB まで（1件「#e.#n199 = :v199, 」で約18文字。200件で約3.6KB）
export function importUpdate(tableName, code, entries, { rev, keyHash, at, expiresAt }) {
    const names = { '#e': 'e', '#u': 'updatedAt', '#x': 'expiresAt', '#r': 'rev', '#p': 'plays', '#k': 'importKey' };
    const values = { ':at': at, ':exp': expiresAt, ':one': 1, ':rev': rev, ':k': keyHash, ':zero': 0 };
    const sets = entries.map(([no, value], i) => {
        names[`#n${i}`] = String(no);
        values[`:v${i}`] = value;
        return `#e.#n${i} = :v${i}`;
    });
    return {
        TableName: tableName,
        Key: { pk: dexPk(code) },
        UpdateExpression: `SET ${sets.join(', ')}, #u = :at, #x = :exp ADD #r :one`,
        ConditionExpression: '#r = :rev AND #k = :k AND #p = :zero',
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values
    };
}

export class DynamoDexStore {
    constructor(tableName, client = DynamoDBDocumentClient.from(new DynamoDBClient({}))) {
        this.tableName = tableName;
        this.client = client;
    }

    async get(code, { consistent = false } = {}) {
        const result = await this.client.send(new GetCommand({ TableName: this.tableName, Key: { pk: dexPk(code) }, ConsistentRead: consistent }));
        return result.Item ?? null;
    }

    // 同じ番号がないか、あっても期限を過ぎていれば置く（TTL の削除は期限から数日遅れるので、期限で見る）
    async create(item, { nowSeconds = 0 } = {}) {
        try {
            await this.client.send(new PutCommand({
                TableName: this.tableName, Item: item,
                ConditionExpression: 'attribute_not_exists(pk) OR #x < :now',
                ExpressionAttributeNames: { '#x': 'expiresAt' },
                ExpressionAttributeValues: { ':now': nowSeconds }
            }));
            return true;
        } catch (error) {
            if (isConditionFailed(error)) return false;
            throw error;
        }
    }

    async putAnswer(code, no, value, options) {
        try {
            await this.client.send(new UpdateCommand(answerUpdate(this.tableName, code, no, value, options)));
            return 'ok';
        } catch (error) {
            if (isConditionFailed(error)) return 'conflict';
            throw error;
        }
    }

    async putImported(code, entries, options) {
        try {
            await this.client.send(new UpdateCommand(importUpdate(this.tableName, code, entries, options)));
            return true;
        } catch (error) {
            if (isConditionFailed(error)) return false;
            throw error;
        }
    }

    // その期間の数を1つ足す。上限に達していたら足さずに false（feedback-store.js と同じ）
    async claimRate(pk, limit, expiresAt) {
        try {
            await this.client.send(new UpdateCommand({
                TableName: this.tableName,
                Key: { pk },
                UpdateExpression: 'SET #e = :e ADD #c :one',
                ConditionExpression: 'attribute_not_exists(#c) OR #c < :limit',
                ExpressionAttributeNames: { '#e': 'expiresAt', '#c': 'count' },
                ExpressionAttributeValues: { ':e': expiresAt, ':one': 1, ':limit': limit }
            }));
            return true;
        } catch (error) {
            if (isConditionFailed(error)) return false;
            throw error;
        }
    }
}
