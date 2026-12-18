/**
 * エンジンによらず同じ値になる数学（DOM に触れない）
 *
 * Math.sin・Math.cos・Math.hypot の末尾の 1 ビットは、JavaScript のエンジンによって違うことがある。
 * ピンボールの物理は、ボールの跳ね返りで小さな違いが大きくなるので、端末とサーバーで再生が食い違わないように、
 * 足し算・引き算・掛け算・割り算・平方根（どれも IEEE 754 で、どのエンジンでも結果が同じ）だけで作る
 */

const TWO_PI = 2 * Math.PI;
const TERMS = 16;   // [-π, π] で、テイラー展開の誤差が 1e-17 より小さくなる項の数

// 角度を [-π, π] に直す
const reduce = (x) => x - Math.round(x / TWO_PI) * TWO_PI;

export function sin(x) {
    const r = reduce(x);
    const r2 = r * r;
    let term = r;
    let sum = r;
    for (let n = 1; n <= TERMS; n++) {
        term = (term * -r2) / ((2 * n) * (2 * n + 1));
        sum += term;
    }
    return sum;
}

export function cos(x) {
    const r = reduce(x);
    const r2 = r * r;
    let term = 1;
    let sum = 1;
    for (let n = 1; n <= TERMS; n++) {
        term = (term * -r2) / ((2 * n - 1) * (2 * n));
        sum += term;
    }
    return sum;
}

export const hypot = (x, y) => Math.sqrt(x * x + y * y);
