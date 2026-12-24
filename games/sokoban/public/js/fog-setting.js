/**
 * タイトルの「見え方」（全部見える・霧の中）。選んだ値は次に始める面から効く（index.js の pickSeed が読む）
 */

import { loadFog, saveFog } from './puzzles/sokoban/fog.js';
import { music } from './music.js';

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
