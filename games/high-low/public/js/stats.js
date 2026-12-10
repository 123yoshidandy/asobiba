/**
 * 1人用の成績（端末に保存する。DOM に触れない）
 *
 * stats：{ plays, best: { score, streak }, correct, guesses }
 *   plays：遊んだ回数、best：得点と連続（1回のゲームでの最高）の自己ベスト、correct・guesses：当たった回数と、予想した回数の合計
 */

export const STATS_KEY = 'high-low.stats';

export const emptyStats = () => ({ plays: 0, best: { score: 0, streak: 0 }, correct: 0, guesses: 0 });

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    if (!raw || typeof raw !== 'object') return emptyStats();
    return {
        plays: count(raw.plays),
        best: { score: count(raw.best?.score), streak: count(raw.best?.streak) },
        correct: count(raw.correct),
        guesses: count(raw.guesses)
    };
}

export function loadStats() {
    try {
        return normalizeStats(JSON.parse(localStorage.getItem(STATS_KEY) ?? 'null'));
    } catch {
        return emptyStats();
    }
}

export function saveStats(stats) {
    try {
        localStorage.setItem(STATS_KEY, JSON.stringify(stats));
    } catch { /* 保存できない環境でも遊べるようにする */ }
}

/**
 * 1人用の1ゲームが終わった（player：ビューの players[0]）
 * 返り値：{ score, streak }（自己ベストを更新したか。最初の1回目は、記録がないので更新にしない）
 */
export function recordSolo(stats, player) {
    const first = stats.plays === 0;
    const updated = { score: !first && player.score > stats.best.score, streak: !first && player.best > stats.best.streak };
    stats.plays++;
    stats.best.score = Math.max(stats.best.score, player.score);
    stats.best.streak = Math.max(stats.best.streak, player.best);
    stats.correct += player.correct;
    stats.guesses += player.correct + player.misses + player.ties;
    return updated;
}
