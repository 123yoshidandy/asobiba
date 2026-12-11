/**
 * CSS のアニメーションの長さに掛ける倍率
 * main.js は puzzle-kit の写し（ここでは直さない）なので、ゲーム側の入り口はこのファイルに分ける
 */

import * as Motion from './motion/motion.js';

// CSS の @keyframes の長さ（calc(... * var(--motion-scale))) を速さに合わせる
const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
applyScale();
Motion.onSpeedChange(applyScale);
