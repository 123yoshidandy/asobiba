/**
 * ファイブハンドレッドの起動
 */

import UI from './ui.js';
import * as Motion from './motion/motion.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

preventZoom();

const paintMotion = () => {
    document.documentElement.style.setProperty('--motion-scale', Motion.speedScale());
    document.documentElement.dataset.motion = Motion.enabled() ? 'normal' : 'off';
};
paintMotion();
Motion.onSpeedChange(paintMotion);

const ui = new UI();
ui.showTitle();
ui.online.boot(); // 招待の URL（?room=）から入る、または前の部屋に戻る
window.__app = ui;

registerServiceWorker();
