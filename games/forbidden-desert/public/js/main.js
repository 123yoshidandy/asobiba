/**
 * 禁断の砂漠の起動
 */

import UI from './ui.js';
import * as Motion from './motion/motion.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は2本指の操作を止める）
// touchmove は止めない（passive でない touchmove があると、スクロールの始まりが遅れるため）
preventZoom();

// 動きの速さを、CSS（--motion-scale・data-motion）に伝える
const paintMotion = () => {
    document.documentElement.style.setProperty('--motion-scale', Motion.speedScale());
    document.documentElement.dataset.motion = Motion.enabled() ? 'normal' : 'off';
};
paintMotion();
Motion.onSpeedChange(paintMotion);

const ui = new UI();
ui.showTitle();
// 確かめるときに、ページの外から状態を見られるようにする
window.__app = ui;
ui.online.boot(); // 招待の URL（?room=）から入る、または前の部屋に戻る

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
