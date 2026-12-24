// 生成や理屈を使わない総当たり：板を順に3通りずつ入れて、答えの数を数える
export function bruteCount(puzzle, limit = 2) {
    const { width, height, pairs, rows, cols } = puzzle;
    const values = new Array(width * height).fill(0);
    const lines = [
        ...rows.map((clue, y) => ({ clue, cells: Array.from({ length: width }, (_, x) => y * width + x) })),
        ...cols.map((clue, x) => ({ clue, cells: Array.from({ length: height }, (_, y) => y * width + x) }))
    ];
    const fits = () => lines.every(({ clue, cells }) => [1, 2].every((s) => {
        if (clue[s - 1] < 0) return true;
        const have = cells.filter(c => values[c] === s).length;
        const open = cells.filter(c => !values[c]).length;
        return have <= clue[s - 1] && have + open >= clue[s - 1];
    }));
    const clash = (c) => values[c] !== 3 && [c % width ? c - 1 : -1, c % width < width - 1 ? c + 1 : -1, c - width, c + width].some(d => d >= 0 && d < values.length && values[d] === values[c]);
    let count = 0;
    const search = (c) => {
        if (count >= limit) return;
        while (c < values.length && values[c]) c++;
        if (c === values.length) { count++; return; }
        const p = pairs[c];
        for (const [a, b] of [[1, 2], [2, 1], [3, 3]]) {
            values[c] = a;
            values[p] = b;
            if (!clash(c) && !clash(p) && fits()) search(c + 1);
            values[c] = 0;
            values[p] = 0;
        }
    };
    search(0);
    return count;
}
