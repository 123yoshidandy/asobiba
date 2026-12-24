/**
 * 積む動物の形（DOM に触れない）。どれも凸の多角形（反時計回り。y は上が正）の組
 * colliders がそのまま当たりと絵の輪郭になる。eye は目の位置、marks は飾りの色の面
 */

import { makeShape } from './physics.js';

const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const oct = (cx, cy, rx, ry) => [[-0.45, -1], [0.45, -1], [1, -0.45], [1, 0.45], [0.45, 1], [-0.45, 1], [-1, 0.45], [-1, -0.45]]
    .map(([x, y]) => [cx + x * rx, cy + y * ry]);
const tri = (a, b, c) => [a, b, c];

const DEFS = [
    { id: 'chick', name: 'ひよこ', color: '#ffd84d', parts: [oct(0, 0, 18, 18), tri([15, -2], [30, 2], [15, 9])], eye: [8, 8] },
    { id: 'cat', name: 'ねこ', color: '#f2a35c', parts: [box(-28, -18, 16, 10), box(6, 0, 36, 28), tri([8, 28], [20, 28], [11, 40]), tri([24, 28], [36, 28], [33, 40]), box(-37, -6, -28, 24)], eye: [27, 17] },
    { id: 'elephant', name: 'ぞう', color: '#9fb0c8', parts: [box(-36, -20, 22, 24), oct(26, 8, 18, 18), box(38, -28, 50, 8)], eye: [30, 14] },
    { id: 'giraffe', name: 'きりん', color: '#f0c043', parts: [box(-26, -8, 22, 14), box(-24, -30, -14, -8), box(10, -30, 20, -8), box(10, 14, 22, 58), box(8, 56, 40, 72)], eye: [28, 66] },
    { id: 'turtle', name: 'かめ', color: '#5cbf7a', parts: [[[-34, -8], [34, -8], [24, 12], [8, 20], [-8, 20], [-24, 12]], box(30, -8, 48, 7), box(-28, -16, -16, -8), box(16, -16, 28, -8)], eye: [42, 1] },
    { id: 'penguin', name: 'ぺんぎん', color: '#4a5a86', parts: [oct(0, 0, 18, 30), box(-18, -36, -2, -28), box(2, -36, 18, -28)], eye: [6, 15] },
    { id: 'rabbit', name: 'うさぎ', color: '#f3e3ee', parts: [oct(-6, -8, 24, 18), oct(14, 10, 15, 14), box(5, 20, 13, 50), box(17, 20, 25, 48)], eye: [20, 13] },
    { id: 'crocodile', name: 'わに', color: '#7fa843', parts: [box(-30, -10, 26, 10), [[26, -10], [58, -10], [58, -2], [26, 12]], [[-62, -10], [-30, -10], [-30, 8]], box(-24, -17, -12, -10), box(10, -17, 22, -10)], eye: [30, 5] },
    { id: 'pig', name: 'ぶた', color: '#f39ab0', parts: [oct(0, 0, 30, 22), box(26, -10, 38, 8), box(-20, -30, -8, -16), box(8, -30, 20, -16)], eye: [16, 8] },
    { id: 'bear', name: 'くま', color: '#b98660', parts: [box(-22, -30, 22, 6), oct(0, 18, 22, 18), oct(-18, 34, 8, 8), oct(18, 34, 8, 8)], eye: [8, 22] },
    { id: 'snake', name: 'へび', color: '#c28adf', parts: [box(-44, -8, -10, 6), box(-18, -8, -4, 28), box(-4, 14, 30, 28), oct(36, 23, 13, 11)], eye: [40, 26] }
];

export const ANIMALS = DEFS.map(def => {
    const shape = makeShape(def.parts);
    const [cx, cy] = shape.offset;
    return Object.freeze({ id: def.id, name: def.name, color: def.color, shape, eye: [def.eye[0] - cx, def.eye[1] - cy] });
});

// 動かない台
export const PLATFORM_HALF = 110;
export const PLATFORM = makeShape([box(-PLATFORM_HALF, -28, PLATFORM_HALF, 0)]);
