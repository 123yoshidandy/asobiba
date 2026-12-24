/**
 * 遊んだ記録（面ごとに、抜けた回数と、いちばん少ない手数）
 */

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
export const keyOf = (level, stage) => `${level}-${stage}`;

export function recordClear(stats, game) {
    const key = keyOf(game.level, game.stage);
    const before = stats?.[key] ?? {};
    const old = count(before.best);
    // ヒントを使った回は、最少の手数に入れない
    const better = game.hints === 0 && (!old || game.moves < old);
    return { stats: { ...stats, [key]: { clears: count(before.clears) + 1, best: better ? game.moves : old } }, better };
}

export const clearedCount = (stats, level, total) => Array.from({ length: total }, (_, i) => i).filter((i) => stats?.[keyOf(level, i)]?.clears).length;

export function firstOpen(stats, level, total) {
    const index = Array.from({ length: total }, (_, i) => i).find((i) => !stats?.[keyOf(level, i)]?.clears);
    return index ?? 0;
}

export function bestText(stats, level, stage, total) {
    const entry = stats?.[keyOf(level, stage)];
    const done = `抜けた面 ${clearedCount(stats, level, total)}/${total}`;
    if (!entry?.clears) return done;
    return `${done}・この面は${entry.best ? `最少 ${entry.best} 手` : 'ヒントで抜けた'}`;
}
