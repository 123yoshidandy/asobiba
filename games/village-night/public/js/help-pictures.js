/**
 * 遊び方の図：役と、夜にすること（docs/help-pictures.md）
 * 役の名前は、ルール（game.js）から出す
 */

import { ROLE_NAMES } from './game.js';

const NIGHT = { wolf: '1人を村から去らせる', seer: '1人が人狼かを知る', knight: '1人を守る', villager: '眠る' };

const SCENES = {
    roles: () => `<span class="pic-panel" role="img" aria-label="${Object.keys(NIGHT).map(role => `${ROLE_NAMES[role]}は夜に${NIGHT[role]}`).join('、')}">${Object.entries(NIGHT)
        .map(([role, text]) => `<span class="pic-card${role === 'wolf' ? ' wolf' : ''}"><b>${ROLE_NAMES[role]}</b><small>${text}</small></span>`).join('')}</span>`
};

export const SCENE_NAMES = Object.keys(SCENES);

export const sceneHtml = (name) => SCENES[name]();

export function renderHelpPictures(root) {
    for (const el of root.querySelectorAll('[data-pic]')) {
        const name = el.dataset.pic;
        if (!SCENES[name]) continue;
        el.classList.add('pic');
        el.innerHTML = sceneHtml(name);
    }
}
