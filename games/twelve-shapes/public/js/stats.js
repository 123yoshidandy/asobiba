/**
 * 遊んだ記録（枠ごとに、完成した回数と、ヒントなしで完成したことがあるか）
 */

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
export const keyOf = (level, stage) => `${level}-${stage}`;

export function recordClear(stats, game) {
    const key = keyOf(game.level, game.stage);
    const before = stats?.[key] ?? {};
    const clean = game.hints === 0;
    return {
        stats: { ...stats, [key]: { clears: count(before.clears) + 1, clean: Boolean(before.clean) || clean } },
        better: clean && !before.clean
    };
}

const indexes = (total) => Array.from({ length: total }, (_, i) => i);
export const clearedCount = (stats, level, total) => indexes(total).filter((i) => stats?.[keyOf(level, i)]?.clears).length;
export const firstOpen = (stats, level, total) => indexes(total).find((i) => !stats?.[keyOf(level, i)]?.clears) ?? 0;

export function bestText(stats, level, stage, total) {
    const entry = stats?.[keyOf(level, stage)];
    const done = `完成した枠 ${clearedCount(stats, level, total)}/${total}`;
    if (!entry?.clears) return done;
    return `${done}・この枠は ${entry.clears} 回${entry.clean ? '（ヒントなしあり）' : ''}`;
}
