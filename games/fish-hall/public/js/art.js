/**
 * 魚と水そうの絵（HTML と SVG）。名前の文字と絵の形で見分け、川の魚は丸、海の魚は角ばった札。肉食は赤いふち（名前の読み上げにも入れる）
 */

import { SPECIES, WATER_NAMES, waterUsed } from './fish.js';

export const fishLabel = (id) => {
    const s = SPECIES[id];
    return `${s.name}（${WATER_NAMES[s.water]}${s.predator ? '・肉食' : ''}・大きさ${s.size}・人気${s.appeal}）`;
};

const LINE = 'stroke="#14303c" stroke-width="1" stroke-linejoin="round"';
const shape = (d, fill) => `<path d="${d}" fill="${fill}" ${LINE}/>`;
const paint = (d, fill) => `<path d="${d}" fill="${fill}"/>`;
const stroke = (d, color, width = 1.5) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const eye = (x, y, r = 1.7) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/><circle cx="${x + 0.4}" cy="${y}" r="${r * 0.6}" fill="#111"/>`;

// 種類の順（fish.js の SPECIES）。40×24 の中に、右向きに描く
const FISH = [
    // メダカ：細くて小さい
    shape('M12 13L5 9v8z', '#f0b45a') + shape('M11 13q8-7 20-3q4 1 4 3q-2 4-10 4q-8 1-14-4z', '#ffd27a') + eye(30, 11.5, 2),
    // テトラ：青い筋と赤い腹
    shape('M13 12L5 6l2 6l-2 6z', '#e0453a') + shape('M11 12q9-10 20-4l4 4q-4 7-12 7q-8 0-12-7z', '#dfe8ee') + paint('M13 11q9-6 21 0q-9-2-21 2z', '#1e86d8') + paint('M14 14q6 1 9 4q-6 0-9-4z', '#e0453a') + eye(29, 10.5),
    // キンギョ：丸い体と長い尾
    shape('M17 12Q10 2 2 3q5 5 3 9q2 4-3 9q8 1 15-9z', '#ff8a5c') + shape('M21 5q4-4 9-1l-3 3z', '#ff8a5c') + '<ellipse cx="25" cy="12.5" rx="11" ry="8" fill="#f2462e" stroke="#14303c"/>' + eye(31, 10, 2.3),
    // ニシキゴイ：白に赤い斑
    shape('M9 12L2 6v12z', '#fff') + shape('M7 12q7-8 19-7q9 1 12 7q-3 6-12 7q-12 1-19-7z', '#fdfaf2') + paint('M15 7q5-2 8 0q0 6-5 6q-4-1-3-6z', '#e8412c') + paint('M27 6q5 1 7 4q-4 3-7 0z', '#e8412c') + paint('M12 14q4-1 6 3q-3 1-6-3z', '#22252c') + stroke('M36 13q2 2 1 5', '#14303c', 1) + eye(32, 10.5),
    // ピラニア：体が高く、下あごに歯
    shape('M13 12L4 6l2 6l-2 6z', '#56646e') + shape('M11 12q3-10 14-10q11 1 12 9l-5 2l5 2q-3 8-13 7q-10-1-13-10z', '#8d9ca6') + paint('M15 16q6 6 17 2q-2 3-8 3q-6 0-9-5z', '#e0453a') + '<path d="M37 11l-6 2l6 2l-2-1.3l-.3-1.4z" fill="#fff" stroke="#14303c" stroke-width=".5"/>' + eye(29, 8, 2),
    // ナマズ：平たい体と長いひげ
    shape('M9 13L2 7q1 6 0 12z', '#5b4634') + shape('M7 13q8-4 16-6q14-1 15 7q-3 6-14 5q-10 0-17-6z', '#7a5f45') + paint('M22 17q9 3 15-2q-4 6-15 2z', '#d9c3a0') + stroke('M35 12q4-4 3-9', '#3a2c20', 1.2) + stroke('M34 16q2 5-3 7', '#3a2c20', 1.2) + stroke('M36 15q4 2 3 7', '#3a2c20', 1.2) + eye(31, 11, 1.6),
    // クマノミ：橙に白いしま
    shape('M12 12L3 6q3 6 0 12z', '#ff8b1f') + shape('M10 12q5-9 16-8q10 1 11 8q-1 7-11 8q-11 1-16-8z', '#ff8b1f') + stroke('M26 4.5q-3 8 0 15', '#fff', 3.5) + stroke('M15.5 6.5q-2 6 0 11', '#fff', 3) + eye(32, 10),
    // タツノコ：立った体と巻いた尾
    shape('M19 2q7-1 8 5l9 1v3l-10 1q-1 2 1 4q3 5-3 8q-6 3-9-1q-2-4 3-4q0 3 3 2q4-2-1-7q-5-5-3-8q-1-2 2-4z', '#ffcf3d') + stroke('M20 9h5M20 13h5', '#b8860b', 1) + eye(23, 6),
    // ナンヨウハギ：青い体と黄色い尾
    shape('M12 12L3 5v14z', '#ffd93b') + shape('M9 12q6-10 18-9q10 2 11 9q-2 8-12 9q-12 1-17-9z', '#2462d8') + paint('M14 9q8-5 15 0q-3 2-5 5q-2 3-7 3q4-2 3-5q-2-2-6-3z', '#0d1d4a') + eye(32, 10),
    // クラゲ：かさと足
    stroke('M13 13q-3 4 0 9M18 13q2 5-1 10M23 13q-2 5 1 10M28 13q3 4 0 9', '#f4a6e0', 1.8) + shape('M8 13q0-11 12.500-11T33 13q-3-2-6 0q-3-2-6.500 0q-3-2-6.500 0q-3-2-6 0z', '#e58fd8') + eye(17, 8, 1.5) + eye(25, 8, 1.5),
    // ウツボ：長い体と開いた口
    shape('M2 17q6-9 12-5q6 4 10-3q4-7 11-5l4 3l-7 2l6 3q-3 5-10 2q-4 10-13 7q-6-3-13-1z', '#8c9a3c') + '<g fill="#4c5418"><circle cx="10" cy="15" r="1.2"/><circle cx="17" cy="17" r="1.4"/><circle cx="23" cy="14" r="1.2"/><circle cx="27" cy="9" r="1.1"/></g>' + eye(32, 7.5, 1.5),
    // サメ：高い背びれと白い腹
    shape('M10 13L2 4q6 2 10 7zM10 14l-6 7q5 0 9-5z', '#64788a') + shape('M17 9l7-8q0 5 4 8z', '#64788a') + shape('M8 13q10-8 22-5q7 2 9 5q-3 5-13 6q-10 1-18-6z', '#7b90a3') + paint('M13 15q12 3 25-2q-4 5-13 5q-7 0-12-3z', '#eef3f6') + stroke('M24 12q-1 2 0 4M27 12q-1 2 0 3', '#3e4e5c', 1) + shape('M20 17l2 6l6-6z', '#64788a') + eye(32, 11, 1.3)
];

const fishSvg = (id) => `<svg class="fish-pic" viewBox="0 0 40 24" aria-hidden="true">${FISH[id]}</svg>`;

export function fishHtml(id, { tag = 'span', cls = '', attrs = '' } = {}) {
    const s = SPECIES[id];
    const type = tag === 'button' ? 'type="button"' : 'role="img"';
    const long = s.name.length >= 6 ? 'long' : '';
    return `<${tag} ${type} class="fish ${s.water} ${s.predator ? 'predator' : ''} ${long} ${cls}" ${attrs} aria-label="${fishLabel(id)}">${fishSvg(id)}<span>${s.name}</span></${tag}>`;
}

// 水の量の目盛り。1目盛りが水1で、魚が使っている分を塗る
export function gaugeHtml(tank) {
    const used = waterUsed(tank);
    return `<span class="gauge" role="img" aria-label="水${tank.size}のうち${used}を使っている">${Array.from({ length: tank.size }, (_, i) => `<i class="${i < used ? 'on' : ''}"></i>`).join('')}</span>`;
}
