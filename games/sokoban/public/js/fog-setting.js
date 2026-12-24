/**
 * タイトルの「見え方」（全部見える・霧の中）。選んだ値は次に始める面から効く（今は index.js の variants が受け持つので、画面からは読み込んでいない）
 */

import { loadJson, saveJson } from './safe-storage.js';
import { music } from './music.js';

const loadFog = () => loadJson('sokoban.fog', false) === true;
const saveFog = (on) => saveJson('sokoban.fog', Boolean(on));

const buttons = [...document.querySelectorAll('#fog button')];
const paint = () => {
    const value = loadFog() ? 'on' : 'off';
    for (const button of buttons) button.setAttribute('aria-checked', String(button.dataset.fog === value));
};
for (const button of buttons) {
    button.addEventListener('click', () => {
        music.play('select');
        saveFog(button.dataset.fog === 'on');
        paint();
    });
}
paint();
