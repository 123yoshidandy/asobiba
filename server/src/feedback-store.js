/**
 * 要望・不具合の受け付け（feedback.js）の DynamoDB の保存先。テーブル FeedbackTable（pk だけ。expiresAt で消える）
 *   FEEDBACK#<時刻>-<乱数>  受け付けた内容（status: pending → Issue にしたら done。scripts/feedback-to-issues.mjs が書き換える）
 *   FBRATE#<日>#<IPの印>    その日の受け付けの数（全体は FBRATE#<日>#all）
 *   FBDUP#<内容の印>        同じ内容の二度押しを防ぐ印（1日。本体と一緒に置く）
 */

import { DynamoDBClient, ConditionalCheckFailedException, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, UpdateCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { claimRateInput } from 'netplay-kit/server/rate-limit.js';

export class DynamoFeedbackStore {
    constructor(tableName, client = DynamoDBDocumentClient.from(new DynamoDBClient({}))) {
        this.tableName = tableName;
        this.client = client;
    }

    // その期間の数を1つ足す。上限に達していたら足さずに false
    async claimRate(pk, limit, expiresAt) {
        try {
            await this.client.send(new UpdateCommand(claimRateInput(this.tableName, pk, limit, expiresAt)));
            return true;
        } catch (error) {
            if (error instanceof ConditionalCheckFailedException || error.name === 'ConditionalCheckFailedException') return false;
            throw error;
        }
    }

    // 全部の pk がなければ、まとめて（1回の TransactWrite で）置く。1つでもあれば何も置かずに false
    // 本体と二度押しの印を別々に置くと、本体の書き込みだけが失敗したときに印が残り、送り直しが「受け付け済み」で消える
    async putAllUnique(items) {
        try {
            await this.client.send(new TransactWriteCommand({
                TransactItems: items.map((Item) => ({ Put: { TableName: this.tableName, Item, ConditionExpression: 'attribute_not_exists(pk)' } }))
            }));
            return true;
        } catch (error) {
            const conditionFailed = error instanceof TransactionCanceledException || error.name === 'TransactionCanceledException';
            if (conditionFailed && (error.CancellationReasons ?? []).some((reason) => reason?.Code === 'ConditionalCheckFailed')) return false;
            throw error;
        }
    }
}
