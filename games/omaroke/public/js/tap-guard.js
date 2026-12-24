/**
 * 続けて押した分が、次の答えに使われないようにする
 * 答えた直後や、問いが出た直後は、同じ位置のボタンが別の意味になる（「受ける」のあとに次の攻撃や「見送る」）
 */

export const TAP_GUARD_MS = 500;

// 指やマウスの click（detail が1以上）だけを無視する。キーボードの操作（detail 0）は通す
export const tooSoon = (detail, elapsed) => detail > 0 && elapsed < TAP_GUARD_MS;

// 自分が今聞かれている問いの目印（聞かれていなければ空）。2回目の攻撃のように、種類が同じでも別の問いは別の目印
export const questionKey = view => (view?.myAction && view.prompt ? `${view.logTotal}:${JSON.stringify(view.prompt)}` : '');
