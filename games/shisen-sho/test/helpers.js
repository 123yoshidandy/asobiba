import { SIZES } from '../public/js/game.js';

// 絵柄の並び（行ごとの配列）から、盤だけの局面を作る（-1 は空き）
export function boardOf(rows) {
    return { cols: rows[0].length, rows: rows.length, tiles: rows.flat() };
}

// 盤を、文字で描く（A〜 が絵柄、. が空き）
export const SIZE_LIST = Object.keys(SIZES);
