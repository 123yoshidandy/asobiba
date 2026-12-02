// 動きの速さの設定（packages/motion の部品）
// main.js は puzzle-kit の写しで直せないので、設定の取り付けはこのファイルに分ける
import * as Motion from './motion/motion.js';

Motion.mountSpeedSetting(document.querySelector('#motion-setting'), { label: '' });
