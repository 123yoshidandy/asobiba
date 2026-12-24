/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 */

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);

export const normalizeStats = (raw) => ({
    played: count(raw?.played),
    clears: count(raw?.clears),
    bestFloor: count(raw?.bestFloor),
    bestTurns: count(raw?.bestTurns),
    bestLevel: count(raw?.bestLevel)
});

// 終わった冒険を記録する。戻り値：{ best }（深さか、宝を取るまでの手数を更新した）
export function recordGame(stats, state) {
    const clear = state.phase === 'clear';
    let best = state.floor > stats.bestFloor;
    stats.played++;
    stats.bestFloor = Math.max(stats.bestFloor, state.floor);
    stats.bestLevel = Math.max(stats.bestLevel, state.player.lv);
    if (clear) {
        stats.clears++;
        if (!stats.bestTurns || state.turn < stats.bestTurns) {
            stats.bestTurns = state.turn;
            best = true;
        }
    }
    return { best };
}

export function bestText(stats) {
    if (!stats.played) return 'まだ記録がありません';
    if (stats.clears) return `宝を ${stats.clears} 回・最短 ${stats.bestTurns} 手`;
    return `最も深く：地下 ${stats.bestFloor} 階（${stats.played} 回）`;
}
