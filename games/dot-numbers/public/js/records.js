// packages/puzzle-kit 0.12.1 からコピーしたファイル。ここでは直さず、packages/puzzle-kit で直してから同期する
/**
 * 種類が出す「追加の記録欄」（手数・押した数など）の最少の記録。DOM に触れない
 * 種類の records（registry.js の先頭のコメント）がなければ、何もしない
 *
 * 保存の形（storageKey の下）：{ <records.key(puzzle)>: 最少の値（metrics が1つなら数、2つ以上なら metrics と同じ順の数の配列） }
 * 値は小さいほど良い。昔のゲームの保存（sokoban.best の [手数, 押した数]・sliding-puzzle.bestMoves の手数）と同じ形なので、そのまま読める
 */

const isCount = (v) => Number.isInteger(v) && v >= 0;

// 種類の records が決まりを満たしているか（満たさなければ理由の文を返す。よければ null）
export function recordsProblem(records) {
    if (records === undefined || records === null) return null;
    if (typeof records !== 'object') return 'records はオブジェクト';
    if (typeof records.storageKey !== 'string' || !records.storageKey) return 'records.storageKey は文字列';
    if (typeof records.key !== 'function') return 'records.key は関数';
    if (typeof records.measure !== 'function') return 'records.measure は関数';
    if (!Array.isArray(records.metrics) || records.metrics.length === 0) return 'records.metrics は1つ以上の配列';
    const ids = new Set();
    for (const metric of records.metrics) {
        if (!metric || typeof metric.id !== 'string' || typeof metric.label !== 'string' || !metric.id || !metric.label) return 'records.metrics の要素は { id, label }';
        ids.add(metric.id);
    }
    return ids.size === records.metrics.length ? null : 'records.metrics の id が重なっている';
}

// 保存から読んだ値を { key: [値, …] } にそろえる（形がおかしい項目は捨てる。投げない）
export function normalizeRecords(raw, count) {
    const all = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return all;
    for (const [key, value] of Object.entries(raw)) {
        const list = Array.isArray(value) ? value : [value];
        if (list.length === count && list.every(isCount)) all[key] = list.slice();
    }
    return all;
}

// 保存する形に戻す（metrics が1つなら、数のまま）
export function serializeRecords(all, count) {
    return Object.fromEntries(Object.entries(all).map(([key, list]) => [key, count === 1 ? list[0] : list]));
}

// 今の値を、これまでの最少と比べて all を更新する
// { best（これまでの最少。今回を含む）, first（このキーで初めて）, improved（値ごとに、最少を更新したか） }
export function updateRecord(all, key, values) {
    const before = all[key];
    const first = !before;
    const best = first ? values.slice() : values.map((v, i) => Math.min(v, before[i]));
    const improved = values.map((v, i) => !first && v < before[i]);
    all[key] = best;
    return { best, first, improved };
}

// 種類の measure の値（metrics と同じ長さの、0 以上の整数の配列）。決まりに合わなければ null
export function measureOf(records, puzzle, state) {
    if (!records) return null;
    let values;
    try {
        values = records.measure(puzzle, state);
    } catch {
        return null; // おかしな状態でも投げない
    }
    return Array.isArray(values) && values.length === records.metrics.length && values.every(isCount) ? values : null;
}

// 解いたときの記録。端末の保存（loadJson・saveJson は storage.js のもの）を更新して、{ values, best, first, improved } を返す（measure できなければ null）
export function recordSolved(records, puzzle, state, { loadJson, saveJson }) {
    const values = measureOf(records, puzzle, state);
    if (!values) return null;
    const count = records.metrics.length;
    const all = normalizeRecords(loadJson(records.storageKey, null), count);
    const result = updateRecord(all, String(records.key(puzzle)), values);
    saveJson(records.storageKey, serializeRecords(all, count));
    return { values, ...result };
}

// 「記録」の画面に出す、覚えている最少の一覧：[{ difficulty, stage, values: [{ label, value }] }]（覚えていなければ空）
// 保存の鍵は問題から作るので、ステージのある種類は面ごと、ない種類は難しさごとに問題を作り直して照らし合わせる（stage は面がなければ null）
export function recordList(type, stages, difficulties, { loadJson }) {
    const records = type.records;
    if (!records) return [];
    const all = normalizeRecords(loadJson(records.storageKey, null), records.metrics.length);
    if (!Object.keys(all).length) return [];
    const problems = stages ?? difficulties.map(difficulty => ({ difficulty, seed: 1 }));
    const seen = new Set();
    return problems.flatMap(problem => {
        let key;
        try {
            key = String(records.key(type.generate(problem.seed, problem.difficulty)));
        } catch {
            return []; // 問題を作れなくても、ほかの記録は出す
        }
        if (seen.has(key) || !Object.hasOwn(all, key)) return [];
        seen.add(key);
        const values = records.metrics.map((metric, i) => ({ label: metric.label, value: all[key][i] }));
        return [{ difficulty: problem.difficulty, stage: stages ? problem : null, values }];
    });
}

// 画面に出す1項目の文（label と値と、記録の一言）
export function metricNote(info, i) {
    if (!info) return '';
    if (info.first) return '初めての記録';
    return info.improved[i] ? '自己ベストを更新' : `自己ベスト ${info.best[i]}`;
}
