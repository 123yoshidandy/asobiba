/**
 * 端末によって結果の最後の桁がずれない三角関数（四則と Math.round・sqrt だけで計算する）
 * 記録をサーバーで再生して結果を確かめるので、球や機体の動きには Math.sin などを使わない
 */

const PI = Math.PI;
const TAU = PI * 2;

export function sin(value) {
    let x = value - Math.round(value / TAU) * TAU;
    if (x > PI / 2) x = PI - x;
    else if (x < -PI / 2) x = -PI - x;
    const q = x * x;
    return x * (1 - q / 6 * (1 - q / 20 * (1 - q / 42 * (1 - q / 72 * (1 - q / 110 * (1 - q / 156))))));
}

export const cos = (value) => sin(value + PI / 2);
export const tan = (value) => sin(value) / cos(value);
export const hypot = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);
