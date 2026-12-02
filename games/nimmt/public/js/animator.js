/**
 * 要素の複製を、元の位置から行き先へ飛ばす
 * 動きを減らす設定のときは動かさない
 */

import * as Motion from './motion/motion.js';

export const DURATION_MS = 480;

export const reducedMotion = () => !Motion.enabled(); // 速さが「なし」（動きを減らす設定を含む）

export const rectOf = (el) => {
    const rect = el?.getBoundingClientRect();
    return rect && rect.width > 0 && rect.height > 0 ? rect : null;
};

// html を from から to へ飛ばす。to の大きさに合わせて縮める。hide を渡すと、着くまでその要素を隠す
export function fly(html, from, to, { delay = 0, hide = null, size = null } = {}) {
    if (!from || !to) return;
    // 部品の fly（複製を飛ばす）で、終わるまで数えてもらう。見た目は .flyer の CSS のまま
    Motion.fly(from, to, { content: html, delay, duration: DURATION_MS, hide, size, className: 'flyer' });
}
