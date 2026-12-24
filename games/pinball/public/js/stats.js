/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{ played, best, total, last }（遊んだ回数・ハイスコア・合計の点・直前の点）
 * 1ゲームは、ボール3個を使い切ったとき（途中でやめたものは数えない）
 * 成績は台ごと。基本の台の鍵は 'stats' のまま
 */

export const statsKey = (table) => (table === 'classic' ? 'stats' : `stats.${table}`);

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);

export const emptyStats = () => ({ played: 0, best: 0, total: 0, last: 0 });

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    if (!raw || typeof raw !== 'object') return emptyStats();
    return { played: count(raw.played), best: count(raw.best), total: count(raw.total), last: count(raw.last) };
}

/**
 * 1ゲームが終わった。返り値：{ best }（ハイスコアを更新したか。はじめての1ゲームも、点が入っていれば更新）
 */
export function recordGame(stats, score) {
    const points = count(score);
    stats.played++;
    stats.total += points;
    stats.last = points;
    const updated = { best: points > stats.best };
    if (updated.best) stats.best = points;
    return updated;
}

// 点の表示（'12,340'）
export const formatScore = (score) => Math.floor(score).toLocaleString('en-US');

// 時間の表示（'2:05'）
export function formatTime(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
