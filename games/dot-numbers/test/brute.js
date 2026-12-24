// 生成や理屈を使わない総当たり：左上から順に数を入れて、答えの数を数える
export function bruteCount(puzzle, limit = 2) {
    const { size, right, down, givens } = puzzle;
    const values = new Array(size * size).fill(0);
    const fits = (dot, a, b) => {
        const step = Math.abs(a - b) === 1;
        const twice = Math.max(a, b) === 2 * Math.min(a, b);
        return dot === 1 ? step : dot === 2 ? twice : !step && !twice;
    };
    let count = 0;
    const search = (c) => {
        if (count >= limit) return;
        if (c === values.length) { count++; return; }
        const x = c % size;
        const y = Math.floor(c / size);
        for (let v = 1; v <= size; v++) {
            if (givens[c] && givens[c] !== v) continue;
            if (values.slice(y * size, c).includes(v)) continue;
            if (Array.from({ length: y }, (_, r) => values[r * size + x]).includes(v)) continue;
            if (x && !fits(right[c - 1], values[c - 1], v)) continue;
            if (y && !fits(down[c - size], values[c - size], v)) continue;
            values[c] = v;
            search(c + 1);
            values[c] = 0;
        }
    };
    search(0);
    return count;
}
