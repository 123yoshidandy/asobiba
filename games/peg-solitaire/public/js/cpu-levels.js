// packages/cpu-level 1.0.0 からコピーしたファイル。ここでは直さず、packages/cpu-level で直してから同期する
/**
 * CPU の強さの id と、古い id の読み替え（normalizeLevel）。
 * 強さは easy / normal / strong の3つ。保存・部屋の設定・画面の選択から読んだ値は、normalizeLevel を通して3つのどれかにそろえる。
 * 知らない値（未定義・null・数値・別の型を含む）は normal。ゲームごとの違い（旧い id の読み替え表・3つ以外の id）は、createNormalizeLevel に渡す。
 */

export const CPU_LEVELS = ['easy', 'normal', 'strong'];

// 多くのゲームが使う、旧い id の読み替え表（hard・expert・master → strong、practice・novice・見習い → easy）
export const STANDARD_ALIASES = Object.freeze({
    hard: 'strong',
    expert: 'strong',
    master: 'strong',
    practice: 'easy',
    novice: 'easy',
    '見習い': 'easy'
});

/**
 * normalizeLevel(id) を作る。
 *   aliases   旧い id → 今の id の表（既定は STANDARD_ALIASES）。今の id（CPU_LEVELS と extraIds）に読み替えるものだけを書く
 *   extraIds  3つのほかに、そのまま通す id（ゲーム固有の強さ。例: 'greedy'）
 * 読み替えの順は、今の id → 読み替え表 → normal。Object.prototype の名前（toString など）も normal になる。
 */
export function createNormalizeLevel({ aliases = STANDARD_ALIASES, extraIds = [] } = {}) {
    const known = new Set([...CPU_LEVELS, ...extraIds]);
    const table = new Map(Object.entries(aliases));
    for (const [from, to] of table) {
        if (!known.has(to)) throw new Error(`読み替え先が知らない id です: ${from} -> ${to}`);
    }
    return function normalizeLevel(id) {
        if (known.has(id)) return id;
        return table.get(id) ?? 'normal';
    };
}
