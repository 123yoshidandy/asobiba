// 生成や理屈を使わない総当たり：1 のマスから騎士の動きで順にたどって、答えの数を数える
export function bruteCount(puzzle, limit = 2) {
    const { width, height, holes, givens } = puzzle;
    const size = width * height;
    const total = size - holes.length;
    const near = Array.from({ length: size }, (_, a) => Array.from({ length: size }, (_, b) => b).filter((b) => {
        const dx = Math.abs(a % width - b % width);
        const dy = Math.abs(Math.floor(a / width) - Math.floor(b / width));
        return dx * dy === 2 && !holes.includes(a) && !holes.includes(b);
    }));
    const where = new Map();
    givens.forEach((v, c) => { if (v) where.set(v, c); });
    const used = new Array(size).fill(false);
    holes.forEach(c => { used[c] = true; });
    // 残りのマスに、入口も出口もないもの・出口だけのもの（行き止まり）が2つ以上あれば、回れない
    const stuck = (from) => {
        let ends = 0;
        for (let c = 0; c < size; c++) {
            if (used[c]) continue;
            const ways = near[c].filter(d => !used[d] || d === from).length;
            if (!ways) return true;
            if (ways === 1 && ++ends > 1) return true;
        }
        return false;
    };
    // 次の最初の数字まで、ちょうど残りの手数で届くか
    const reachable = (from, value) => {
        let next = value + 1;
        while (next <= total && !where.has(next)) next++;
        if (next > total) return true;
        let now = new Set([from]);
        for (let k = value; k < next; k++) {
            const step = new Set();
            for (const c of now) for (const d of near[c]) if (!used[d] && (!givens[d] || (k + 1 === next && d === where.get(next)))) step.add(d);
            now = step;
        }
        return now.has(where.get(next));
    };
    let count = 0;
    const walk = (c, value) => {
        if (count >= limit) return;
        if (value === total) { count++; return; }
        used[c] = true;
        if (!stuck(c) && reachable(c, value)) {
            const must = where.get(value + 1);
            for (const d of near[c]) {
                if (used[d] || (must !== undefined ? d !== must : givens[d])) continue;
                walk(d, value + 1);
            }
        }
        used[c] = false;
    };
    walk(where.get(1), 1);
    return count;
}
