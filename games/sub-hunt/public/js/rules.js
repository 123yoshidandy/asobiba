/**
 * 潜水艦さがしの盤の計算（DOM に依存しない純粋な関数）
 * 升目は 0〜size*size-1（左上から右へ）。列は A〜、行は 1〜
 */

export const SONAR_FAR = 3; // ソナーは、これ以上の距離は「3以上」とだけ答える
export const DIRS = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
export const DIR_NAMES = { N: '北（上）', E: '東（右）', S: '南（下）', W: '西（左）' };
export const QUERY_TYPES = ['sonar', 'bearing', 'charge'];

export const colOf = (size, cell) => cell % size;
export const rowOf = (size, cell) => Math.floor(cell / size);
export const cellName = (size, cell) => `${'ABCDEFGH'[colOf(size, cell)]}${rowOf(size, cell) + 1}`;
export const isCell = (size, cell) => Number.isInteger(cell) && cell >= 0 && cell < size * size;

// 距離の輪：となり8方向を1歩とする（四角い輪）
export const ringDistance = (size, a, b) => Math.max(Math.abs(colOf(size, a) - colOf(size, b)), Math.abs(rowOf(size, a) - rowOf(size, b)));

// 調べた結果。query：{ kind: 'sonar', cell } | { kind: 'bearing', cell, axis: 'x'|'y' } | { kind: 'charge', cell }
export function answerOf(size, query, sub) {
    if (query.kind === 'sonar') return Math.min(ringDistance(size, query.cell, sub), SONAR_FAR);
    if (query.kind === 'bearing') {
        const of = query.axis === 'x' ? colOf : rowOf;
        const diff = of(size, sub) - of(size, query.cell);
        if (diff === 0) return 'same';
        return query.axis === 'x' ? (diff < 0 ? 'W' : 'E') : (diff < 0 ? 'N' : 'S');
    }
    const d = ringDistance(size, query.cell, sub);
    return d === 0 ? 'hit' : d === 1 ? 'near' : 'miss';
}

export function answerText(entry) {
    if (entry.kind === 'sonar') return entry.answer === 0 ? '真下にいる' : entry.answer >= SONAR_FAR ? '距離3以上' : `距離${entry.answer}の輪`;
    if (entry.kind === 'bearing') {
        if (entry.answer === 'same') return entry.axis === 'x' ? '同じ列' : '同じ行';
        return { W: '左の方にいる', E: '右の方にいる', N: '上の方にいる', S: '下の方にいる' }[entry.answer];
    }
    return { hit: '命中', near: 'かすった（すぐ隣）', miss: '外れ' }[entry.answer];
}

// 1〜2マスまっすぐ進める先
export function destinations(size, cell) {
    const list = [];
    for (const [dir, [dx, dy]] of Object.entries(DIRS)) {
        for (const steps of [1, 2]) {
            const x = colOf(size, cell) + dx * steps;
            const y = rowOf(size, cell) + dy * steps;
            if (x >= 0 && x < size && y >= 0 && y < size) list.push({ cell: y * size + x, dir, steps });
        }
    }
    return list;
}

// 公開された記録（調べた結果と、動いた方角）から、潜水艦がいる見込みを升目ごとに求める
// 動きは、行ける先のどれも同じ確からしさとする。0 の升目には、いない
export function beliefOf(size, history) {
    let p = new Array(size * size).fill(1 / (size * size));
    for (const entry of history) p = stepBelief(size, p, entry);
    return p;
}

export function stepBelief(size, p, entry) {
    let next;
    if (entry.kind === 'move') {
        next = new Array(size * size).fill(0);
        p.forEach((value, cell) => {
            if (value === 0) return;
            const all = destinations(size, cell);
            all.forEach(d => { if (d.dir === entry.dir) next[d.cell] += value / all.length; });
        });
    } else {
        next = p.map((value, cell) => (value > 0 && answerOf(size, entry, cell) === entry.answer ? value : 0));
    }
    const total = next.reduce((sum, v) => sum + v, 0);
    return total > 0 ? next.map(v => v / total) : next;
}

export const candidatesOf = (p) => p.flatMap((v, cell) => (v > 0 ? [cell] : []));
