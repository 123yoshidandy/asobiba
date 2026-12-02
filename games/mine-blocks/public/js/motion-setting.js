// 動きの速さの設定（packages/motion の部品）
// このゲームのほかの JS はモジュールでないため、設定の取り付けはこのファイルに分け、
// クリア演出（effects.js）から使えるよう window.Motion にも出す
import * as Motion from './motion/motion.js';

window.Motion = Motion;

// CSS の動き（置いたときの弾み・クリアの波・紙吹雪）の長さに、速さの倍率を掛ける
const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
applyScale();
Motion.onSpeedChange(applyScale);
Motion.mountSpeedSetting(document.querySelector('#motion-setting'), { label: '' });
