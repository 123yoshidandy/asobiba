/**
 * 共有図鑑（dex.js）の DynamoDB の保存先。テーブル DexTable（pk だけ。expiresAt で消える）
 *   DEX#shared                  図鑑（1つだけ）。{ code, createdAt, updatedAt, expiresAt, rev, plays, e: { 番号: [回答者名, 時刻, 置いた時刻?] } }
 *                               rev は書き込みのたびに1つ増える版、plays は答えの数。以前の DEX#<合言葉（3桁）> は使わず、TTL で消えるのを待つ
 *   DEXRATE#w#<時>#<IPの印>     その時間の書き込みの数（答え）
 *   DEXRATE#wc#<時>#shared      その時間の図鑑への新しい答えの数（IP を替えても数える）
 * 先着勝ちは、答えの番号がまだないことを条件にした1回の更新で決まる（同時に答えても、後の更新は条件で落ちる）
 */

import { DynamoDBClient, ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { claimRateInput } from 'netplay-kit/server/rate-limit.js';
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

    // その期間の数を1つ足す。上限に達していたら足さずに false
    async claimRate(pk, limit, expiresAt) {
        try {
            await this.client.send(new UpdateCommand(claimRateInput(this.tableName, pk, limit, expiresAt)));
            return true;
        } catch (error) {
            if (isConditionFailed(error)) return false;
            throw error;
        }
    }
}
