/**
 * 要望・不具合の受け付け（feedback.js）の DynamoDB の保存先。テーブル FeedbackTable（pk だけ。expiresAt で消える）
 *   FEEDBACK#<時刻>-<乱数>  受け付けた内容（status: pending → Issue にしたら done。scripts/feedback-to-issues.mjs が書き換える）
 *   FBRATE#<日>#<IPの印>    その日の受け付けの数（全体は FBRATE#<日>#all）
 *   FBDUP#<内容の印>        同じ内容の二度押しを防ぐ印（1日）
 */

import { DynamoDBClient, ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

export class DynamoFeedbackStore {
    constructor(tableName, client = DynamoDBDocumentClient.from(new DynamoDBClient({}))) {
        this.tableName = tableName;
        this.client = client;
    }

    // その日の数を1つ足す。上限に達していたら足さずに false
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
            if (error instanceof ConditionalCheckFailedException || error.name === 'ConditionalCheckFailedException') return false;
            throw error;
        }
    }

    // 同じ pk がなければ置く。あれば置かずに false
    async putUnique(item) {
        try {
            await this.client.send(new PutCommand({ TableName: this.tableName, Item: item, ConditionExpression: 'attribute_not_exists(pk)' }));
            return true;
        } catch (error) {
            if (error instanceof ConditionalCheckFailedException || error.name === 'ConditionalCheckFailedException') return false;
            throw error;
        }
    }
}
