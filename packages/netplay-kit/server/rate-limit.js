/**
 * 回数の上限の数え方（feedback・dex の保存先が共有する）
 * どちらも「その期間の数を1つ足す。上限に達していたら足さずに false」
 * AWS SDK は読み込まない（手元のテストでも読めるように）。DynamoDB の保存先は claimRateInput を UpdateCommand に渡し、
 * ConditionalCheckFailedException を false にする
 */

// DynamoDB の UpdateCommand の入力：条件付きの ADD（項目がないか、数が上限より小さいときだけ足す）
export function claimRateInput(tableName, pk, limit, expiresAt) {
    return {
        TableName: tableName,
        Key: { pk },
        UpdateExpression: 'SET #e = :e ADD #c :one',
        ConditionExpression: 'attribute_not_exists(#c) OR #c < :limit',
        ExpressionAttributeNames: { '#e': 'expiresAt', '#c': 'count' },
        ExpressionAttributeValues: { ':e': expiresAt, ':one': 1, ':limit': limit }
    };
}

// 手元のテスト用（DynamoDB 版と同じ振る舞い）。items は pk → 項目の Map
export function claimRateInMemory(items, pk, limit, expiresAt) {
    const item = items.get(pk) ?? { pk, count: 0, expiresAt };
    if (item.count >= limit) return false;
    items.set(pk, { ...item, count: item.count + 1 });
    return true;
}
