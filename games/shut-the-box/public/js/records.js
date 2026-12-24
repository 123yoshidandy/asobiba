/**
 * 記録（localStorage）
 * 点数は低いほどよいので、点数の低い順に上位10回の点数と日付、遊んだ回数、平均を出すための合計を持つ
 * 合計点はラウンド数で大きく違うので、ラウンド数ごとに分ける（byRounds）。
 * いちばん外の plays・sum・top は、ラウンド数を残していなかったころの記録（以前の記録）。残すだけで、今の順位やベストには使わない
 */

const RECORDS_KEY = 'shut-the-box.records';
const TOP = 10;

const empty = () => ({ plays: 0, sum: 0, top: [] });

const bucket = (saved) => {
    if (!saved || !Array.isArray(saved.top) || !Number.isFinite(saved.plays) || !Number.isFinite(saved.sum)) return empty();
    return { plays: saved.plays, sum: saved.sum, top: saved.top.filter(r => Number.isFinite(r?.score)).slice(0, TOP) };
};

function readSaved() {
    try {
        return JSON.parse(localStorage.getItem(RECORDS_KEY) ?? 'null');
    } catch {
        return null;
    }
}

// rounds のラウンド数の記録。null なら、以前の記録（ラウンド数なし）
export function loadRecords(rounds = null) {
    const saved = readSaved();
    return bucket(rounds === null ? saved : saved?.byRounds?.[rounds]);
}

// 記録のあるラウンド数（小さい順）
export function recordedRounds() {
    return Object.keys(readSaved()?.byRounds ?? {}).map(Number).filter(n => loadRecords(n).plays > 0).sort((a, b) => a - b);
}

export const bestOf = (records) => records.top[0]?.score ?? null;

// 1回分を足す。順位とベストは、同じラウンド数の中で数える
// { records, rank（上位に入った順位。入らなければ null）, best（自己ベストを更新したか。点数は低いほどよい）}
export function addRecord({ score, rounds = null, opponents = 0, level = null, won = false }, now = new Date()) {
    const records = loadRecords(rounds);
    const previousBest = bestOf(records);
    const entry = { score, date: now.toISOString().slice(0, 10), opponents, level, won };
    records.plays++;
    records.sum += score;
    records.top.push(entry);
    // 同じ点数なら、先に出した記録を上にする（sort は安定）
    records.top.sort((a, b) => a.score - b.score);
    records.top = records.top.slice(0, TOP);
    const index = records.top.indexOf(entry);
    const saved = readSaved();
    const legacy = bucket(saved);
    const all = rounds === null
        ? { ...records, byRounds: saved?.byRounds ?? {} }
        : { ...legacy, byRounds: { ...saved?.byRounds, [rounds]: records } };
    try {
        localStorage.setItem(RECORDS_KEY, JSON.stringify(all));
    } catch { /* 保存できない環境でも遊べるようにする */ }
    return { records, rounds, rank: index >= 0 ? index + 1 : null, best: previousBest === null || score < previousBest, score };
}
