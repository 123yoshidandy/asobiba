/**
 * 遊んだ記録（大きさと難しさごとに、完成した回数と、いちばん少ない手数）
 */

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
export const keyOf = (n, level) => `${n}-${level}`;

export function recordClear(stats, game) {
    const key = keyOf(game.n, game.level);
    const before = stats?.[key] ?? {};
    const clears = count(before.clears) + 1;
    // ヒントを使った回は、最少の手数に入れない
    const old = count(before.best);
    const better = game.hints === 0 && (!old || game.moves < old);
    return { stats: { ...stats, [key]: { clears, best: better ? game.moves : old } }, better };
}

export function bestText(stats, n, level) {
    const entry = stats?.[keyOf(n, level)];
    if (!entry?.clears) return 'まだ記録がありません';
    return `完成 ${entry.clears} 回${entry.best ? `・最少 ${entry.best} 手（ヒントなし）` : ''}`;
}
