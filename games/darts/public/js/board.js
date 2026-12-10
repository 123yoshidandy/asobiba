/**
 * ダーツボードの形と得点（DOM に依存しない）
 * 座標は、ボードの中心を原点にした mm。x は右、y は下。20 のセグメントが真上（y が負の向き）
 * 標準のボード：ブル（内側 半径 6.35mm・外側 15.9mm）、トリプル（99〜107mm）、ダブル（162〜170mm）、20 分割
 */

import { createRandom } from './random.js';

// セグメントの数字（真上の 20 から時計回り）
export const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

export const R_BULL = 6.35;        // 内側のブル（ダブルブル、50点）
export const R_OUTER_BULL = 15.9;  // 外側のブル（25点）
export const R_TRIPLE_IN = 99;
export const R_TRIPLE_OUT = 107;
export const R_DOUBLE_IN = 162;
export const R_DOUBLE_OUT = 170;   // これより外は得点なし
export const R_NUMBERS = 186;      // 数字を描く半径（描画用）
export const WORLD = 200;          // 狙える範囲（±mm）

// 狙いのばらつき（半径 mm）。人は、時間とともに小さくなる円の大きさで投げる
export const SPREAD_FLOOR = 5;
export const SPREAD_CEIL = 70;

export const SEGMENT_DEG = 18;

// 位置から、当たったところを求める
// 返り値：{ ring: 'bull'|'outer-bull'|'single'|'double'|'triple'|'miss', number（得点の元の数字。外れは 0）, mult, points, label, name }
export function scoreAt(x, y) {
    const r = Math.hypot(x, y);
    if (r <= R_BULL) return hit('bull', 25, 2);
    if (r <= R_OUTER_BULL) return hit('outer-bull', 25, 1);
    if (r > R_DOUBLE_OUT) return hit('miss', 0, 0);
    const number = ORDER[segmentIndex(x, y)];
    if (r > R_DOUBLE_IN) return hit('double', number, 2);
    if (r > R_TRIPLE_IN && r <= R_TRIPLE_OUT) return hit('triple', number, 3);
    return hit('single', number, 1);
}

// 真上を 0 度として時計回りの角度から、セグメントの番号（ORDER の添字）を求める
export function segmentIndex(x, y) {
    const deg = (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360;
    return Math.floor(((deg + SEGMENT_DEG / 2) % 360) / SEGMENT_DEG);
}

function hit(ring, number, mult) {
    return { ring, number, mult, points: number * mult, label: labelOf(ring, number), name: nameOf(ring, number) };
}

// 短い表記（T20・D16・5・BULL・25・MISS）
export function labelOf(ring, number) {
    switch (ring) {
        case 'bull': return 'BULL';
        case 'outer-bull': return '25';
        case 'miss': return 'MISS';
        case 'triple': return `T${number}`;
        case 'double': return `D${number}`;
        default: return `S${number}`;
    }
}

export function nameOf(ring, number) {
    switch (ring) {
        case 'bull': return 'インナーブル';
        case 'outer-bull': return 'アウターブル';
        case 'miss': return '外れ';
        case 'triple': return `トリプル${number}`;
        case 'double': return `ダブル${number}`;
        default: return `シングル${number}`;
    }
}

// ダブルとして数える（ダブルアウトで上がれる）か：ダブルとインナーブル
export const isDouble = (hitInfo) => hitInfo.ring === 'double' || hitInfo.ring === 'bull';

const round2 = (v) => Math.round(v * 100) / 100;

// 狙い（aimX, aimY）と、ばらつきの半径 spread と乱数のシードから、刺さる位置を決める
// 同じ入力からは、どの環境でも同じ位置になる（円の中に一様に散らす）
export function landing(aimX, aimY, spread, seed) {
    const random = createRandom(seed);
    const angle = random() * Math.PI * 2;
    const distance = spread * Math.sqrt(random());
    return { x: round2(aimX + Math.cos(angle) * distance), y: round2(aimY + Math.sin(angle) * distance) };
}

// セグメント（ORDER の添字）の真ん中の方向
const angleOf = (index) => index * SEGMENT_DEG * Math.PI / 180;
export const indexOfNumber = (number) => ORDER.indexOf(number);

// 狙う場所の座標：'S'（内側のシングル）・'D'・'T'・'OB'・'BULL'
export function aimPoint(kind, number = 0) {
    if (kind === 'BULL') return { x: 0, y: 0 };
    if (kind === 'OB') return { x: 0, y: -11.1 };
    const radius = kind === 'T' ? (R_TRIPLE_IN + R_TRIPLE_OUT) / 2 : kind === 'D' ? (R_DOUBLE_IN + R_DOUBLE_OUT) / 2 : (R_OUTER_BULL + R_TRIPLE_IN) / 2;
    const a = angleOf(indexOfNumber(number));
    return { x: round2(Math.sin(a) * radius), y: round2(-Math.cos(a) * radius) };
}

// 狙った場所の種類と数字の表記（ヒントの文）
export function aimLabel(kind, number) {
    if (kind === 'BULL') return 'BULL';
    if (kind === 'OB') return '25';
    return `${kind === 'S' ? 'S' : kind}${number}`;
}

// 人が円の大きさで投げるときの、時間と円の大きさの関係（秒 → 半径 mm）
// 離すまで、最大 → 最小 → 最大 … と滑らかに往復する（最小のときに離すとばらつきが小さい）
export const SPREAD_MIN_HUMAN = 10;
export const SPREAD_MAX_HUMAN = 60;
export const BREATH_SECONDS = 2.6;   // 最大から最小を経て最大に戻るまで
export function breathSpread(seconds) {
    const phase = (seconds / BREATH_SECONDS) * Math.PI * 2;
    const t = (1 - Math.cos(phase)) / 2; // 0（最大）→ 1（最小）→ 0
    return SPREAD_MAX_HUMAN - (SPREAD_MAX_HUMAN - SPREAD_MIN_HUMAN) * t;
}
