/**
 * 縦持ちの大きさ：t は盤面の駒、f は工房の駒、cols は工房を1行に並べる数（DOM に依存しない）
 */

const TOP = 44;
const GAP = 6;

export function portraitSizes(width, height, factoryCount, opponents) {
    const w = Math.min(width, 560) - 16;
    const oppH = opponents ? 86 : 0;
    const rowsOf = cols => Math.ceil(factoryCount / cols);
    const widest = cols => (w - (cols - 1) * GAP) / cols / 2.6;
    // 高さ：上のバー + 相手 + 工房 + 中央 + 自分の盤面 + すき間
    const need = (t, f, rows) => TOP + oppH + rows * (f * 2.6) + (rows - 1) * GAP + (f + 16) + (30 + 5 * (t + 3) + t + 22) + 46;

    // まず1行に5つまで並べて、盤面の駒の大きさを決める
    let cols = Math.min(5, factoryCount);
    let f = Math.min(30, widest(cols));
    let t = Math.min(40, w / 11.6);
    let guard = 0;
    while (need(t, f, rowsOf(cols)) > height && guard++ < 60) {
        t *= 0.97;
        f *= 0.98;
    }
    t = Math.floor(t);
    f = Math.floor(f);

    // 盤面の駒はそのままで、工房の駒がもっと大きくなる並べ方があれば使う（2人は 3+2、3人は 4+3）
    for (const next of [cols, Math.ceil(factoryCount / 2)]) {
        const rows = rowsOf(next);
        const tall = (height - need(t, 0, rows)) / (rows * 2.6 + 1);
        const size = Math.floor(Math.min(40, widest(next), tall));
        if (size > f) {
            f = size;
            cols = next;
        }
    }
    return { t, f, cols };
}
