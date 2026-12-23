/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{
 *   easy・normal・hard：難しさごとの { played, won, bestMoves, bestMs, noPlace }（noPlace は、今の札を一度も置かずに上がった回数）
 *   free：難しさがなかったころの記録（同じ形。その配置の続きを終えたときも、ここに入る）
 * }
 * 最少の手数・最短のタイム・置かずに上がった回数は、ヒントを使わずに上がったときだけ更新する
 * 手数は 26 + 置いた回数にしかならないので、画面の目標は「置かずに上がり」にする（最少の手数は、難しさのない記録の表示に使う）
 */

const emptyRow = () => ({ played: 0, won: 0, bestMoves: null, bestMs: null, noPlace: 0 });
export const STAT_ROWS = ['free', 'easy', 'normal', 'hard'];
export const emptyStats = () => Object.fromEntries(STAT_ROWS.map(name => [name, emptyRow()]));

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const best = (value) => (Number.isFinite(value) && value > 0 ? value : null);

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    const stats = emptyStats();
    if (!raw || typeof raw !== 'object') return stats;
    for (const name of STAT_ROWS) {
        const row = raw[name];
        if (row && typeof row === 'object') stats[name] = { played: count(row.played), won: count(row.won), bestMoves: best(row.bestMoves), bestMs: best(row.bestMs), noPlace: count(row.noPlace) };
    }
    return stats;
}

/**
 * 1ゲームが終わった（won：上がったか。上がらずにやめたら false。difficulty：難しさ。なければ free の行）
 * 返り値：{ bestMoves, bestMs, noPlace }（最少の手数・最短のタイムを更新したか、置かずに上がったか）
 */
export function recordGame(stats, { won, moves = 0, ms = 0, hints = 0, placed, difficulty }) {
    const row = stats[STAT_ROWS.includes(difficulty) ? difficulty : 'free'];
    row.played++;
    const updated = { bestMoves: false, bestMs: false, noPlace: false };
    if (!won) return updated;
    row.won++;
    if (hints > 0) return updated;
    if (placed === 0) {
        row.noPlace++;
        updated.noPlace = true;
    }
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
