/**
 * 指の動きの見分け（DOM に触れない）
 */

const SLIDE_PX = 8;

/** 横へ走らせる指の動きか。上下のはらいでは走らせない */
export const slides = (dx, dy) => Math.abs(dx) > SLIDE_PX && Math.abs(dx) >= Math.abs(dy);
