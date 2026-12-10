/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{ played, won, bestMoves, bestMs, fewest }
 *   played     遊んだ回数（上がった・行き詰まった・途中でやめた）
 *   won        上がった回数
 *   bestMoves  上がったときの、最少の手数（上がるには51手かかるので、ふつうは51手。ここは「同じ」になる）
 *   bestMs     上がったときの、最短のタイム
 *   fewest     行き詰まった・やめたときの、残った山の最少の数（上がると 1）
 * 最短のタイムと、残りの山の最少は、ヒントを使わずに終えたときだけ比べる
 */

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const best = (value) => (Number.isFinite(value) && value > 0 ? value : null);

export const emptyStats = () => ({ played: 0, won: 0, bestMs: null, fewest: null });

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    if (!raw || typeof raw !== 'object') return emptyStats();
    const fewest = Number.isInteger(raw.fewest) && raw.fewest >= 1 && raw.fewest <= 52 ? raw.fewest : null;
    return { played: count(raw.played), won: count(raw.won), bestMs: best(raw.bestMs), fewest };
}

/**
 * 1ゲームが終わった（won：上がったか。piles：終わったときに残った山の数。上がれば 1）
 * 返り値：{ bestMs, fewest }（最短のタイム・残りの山の最少を更新したか）
 */
export function recordGame(stats, { won, piles, ms = 0, hints = 0 }) {
    stats.played++;
    const updated = { bestMs: false, fewest: false };
    if (won) stats.won++;
    if (hints > 0) return updated;
    if (Number.isInteger(piles) && piles >= 1 && (stats.fewest === null || piles < stats.fewest)) {
        stats.fewest = piles;
        updated.fewest = true;
    }
    if (won && best(ms) && (stats.bestMs === null || ms < stats.bestMs)) {
        stats.bestMs = ms;
        updated.bestMs = true;
    }
    return updated;
}

// タイムの表示（'2:05'。1時間を超えたら '1:02:05'）
export function formatTime(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
