/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{
 *   free:  { played, won, bestMoves, bestMs }（記録は手数とタイム）
 * }
 * 最少の手数と最短のタイムは、ヒントを使わずに上がったときだけ比べる
 */

const emptyRow = () => ({ played: 0, won: 0, bestMoves: null, bestMs: null });
export const emptyStats = () => ({ free: emptyRow() });

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const best = (value) => (Number.isFinite(value) && value > 0 ? value : null);

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    const stats = emptyStats();
    if (!raw || typeof raw !== 'object') return stats;
    const row = raw.free;
    if (row && typeof row === 'object') stats.free = { played: count(row.played), won: count(row.won), bestMoves: best(row.bestMoves), bestMs: best(row.bestMs) };
    return stats;
}

/**
 * 1ゲームが終わった（won：上がったか。上がらずにやめたら false）
 * 返り値：{ bestMoves, bestMs }（最少の手数・最短のタイムを更新したか）
 */
export function recordGame(stats, { won, moves = 0, ms = 0, hints = 0 }) {
    const row = stats.free;
    row.played++;
    const updated = { bestMoves: false, bestMs: false };
    if (!won) return updated;
    row.won++;
    if (hints > 0) return updated;
    if (row.bestMoves === null || moves < row.bestMoves) {
        row.bestMoves = moves;
        updated.bestMoves = true;
    }
    if (row.bestMs === null || ms < row.bestMs) {
        row.bestMs = ms;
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
