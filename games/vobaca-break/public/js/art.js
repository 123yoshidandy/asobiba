/**
 * 札の絵（HTML と CSS）と、題の絵（SVG）。どれも文字と図形で自作したもの
 * カードの絵が読めたときは、札の下地に公式の画像を重ねる（card-art.js）
 */

import { AREAS, AREA_LETTERS, AREA_NAMES, CARDS, DECKS } from './cards.js';
import { artHtml } from './card-art.js';

const pointText = (value) => (value === null ? '－' : String(value));

// 絵のない札の図柄（自作の簡単な形。色は学校の色を引き継ぐ）。ポジションごとと、イベント
const BALL = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/><path d="M${x - r} ${y}q${r} ${-r * 0.7} ${r * 2} 0M${x} ${y - r}q${r * 0.7} ${r} 0 ${r * 2}"/>`;
const MOTIFS = {
    S: `${BALL(16, 7, 5.5)}<path d="M9 23v-6l-3-5M9 17l3-4M23 23v-6l3-5M23 17l-3-4"/>`,   // 両手で上げる
    WS: `${BALL(22, 14, 7)}<path d="M2 3l10 5M2 11l9 3M9 2l8 3"/>`,   // 打ち込んだ球
    MB: `<path d="M2 14h28M2 19h28M2 14v9M9 14v9M16 14v9M23 14v9M30 14v9M9 11V4q2-3 4 0v7M19 11V4q2-3 4 0v7"/>`,   // ネットと2本の手
    Li: `${BALL(16, 6, 5)}<path d="M3 13l13 8 13-8"/>`,   // そろえた腕で受ける
    event: `<circle cx="12" cy="14" r="8"/><path d="M12 6h17v7h-9M12 11v3h3M5 4L3 2M12 3V1"/>`   // 笛
};
export const motifHtml = (code) => {
    const c = CARDS[code];
    const shape = c.event ? MOTIFS.event : MOTIFS[c.position] ?? BALL(16, 12, 9);
    return `<svg class="k-motif" viewBox="0 0 32 24" aria-hidden="true" focusable="false">${shape}</svg>`;
};

// 読み上げ用：名前と、段ごとの数
export function cardLabel(code) {
    const c = CARDS[code];
    const school = DECKS[c.team]?.short ?? '';
    if (c.event) return `イベント ${c.name}（${c.timing.map(t => AREA_NAMES[t]).join('・')}で使う）${school}`;
    return `${c.name} ${school} ${AREAS.map((area, i) => `${AREA_NAMES[area]}${pointText(c.points[i])}`).join('、')}${c.skill ? '、スキルあり' : ''}`;
}

// focus：今の段。その段の数を目立たせる
export function cardHtml(code, { cls = '', attrs = '', tag = 'span', focus = '', order = '' } = {}) {
    const c = CARDS[code];
    const type = tag === 'button' ? 'type="button"' : 'role="img"';
    // 名前と数のあいだ。絵のある札では出さない
    const mid = `<span class="k-mid"><span class="k-fill">${motifHtml(code)}<span class="k-school">${DECKS[c.team]?.short ?? ''}</span></span></span>`;
    const body = c.event
        ? `<span class="k-name ellipsis">${c.short}</span>${mid}<span class="k-event">イベント</span><span class="k-timing">${c.timing.map(t => AREA_NAMES[t]).join('・')}</span>`
        : `<span class="k-name ellipsis">${c.short}</span><span class="k-pos">${c.position}${c.skill ? '<i class="k-skill">★</i>' : ''}</span>${mid}
            <span class="k-points">${AREAS.map((area, i) => `<span class="${area === focus ? 'on' : ''}"><i>${AREA_LETTERS[area]}</i><b>${pointText(c.points[i])}</b></span>`).join('')}</span>`;
    return `<${tag} ${type} class="card ${c.team} ${c.event ? 'event' : ''} ${cls}" ${attrs} aria-label="${cardLabel(code)}">${artHtml(code)}${order ? `<em class="k-order">${order}</em>` : ''}${body}</${tag}>`;
}

export const ball = (size = 40) => `<svg viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true"><circle cx="32" cy="32" r="28" fill="#fff6dc" stroke="#22304f" stroke-width="3"/><g fill="none" stroke="#22304f" stroke-width="3" stroke-linecap="round"><path d="M32 32C24 20 24 11 28 4.5M32 32c-2-10 2-20 13-24M32 32c14 1 22 7 26 14M32 32c10-4 20-1 28 3M32 32C22 41 12 44 6 42M32 32c-5 10-4 20 4 27.5"/></g></svg>`;

export const titleArt = () => `<svg viewBox="0 0 300 120" width="300" height="120" aria-hidden="true">
    <rect x="10" y="98" width="280" height="10" rx="5" fill="#e0893a"/>
    <path d="M150 100V26" stroke="#dfe6f5" stroke-width="5" stroke-linecap="round"/>
    <g stroke="#dfe6f5" stroke-width="2" opacity=".75"><path d="M118 34h64M118 44h64M118 54h64M118 64h64M118 34v30M129 34v30M140 34v30M161 34v30M172 34v30M182 34v30"/></g>
    <path d="M52 92C80 20 120 6 196 34" fill="none" stroke="#ffb347" stroke-width="4" stroke-dasharray="3 10" stroke-linecap="round"/>
    <g transform="translate(196 16) scale(.72)"><circle cx="32" cy="32" r="28" fill="#fff6dc" stroke="#22304f" stroke-width="3"/><g fill="none" stroke="#22304f" stroke-width="3" stroke-linecap="round"><path d="M32 32C24 20 24 11 28 4.5M32 32c14 1 22 7 26 14M32 32C22 41 12 44 6 42"/></g></g>
    <g><rect x="28" y="62" width="26" height="36" rx="5" fill="#20242e" stroke="#ff9a3c" stroke-width="3"/><rect x="60" y="62" width="26" height="36" rx="5" fill="#20242e" stroke="#ff9a3c" stroke-width="3"/></g>
    <g><rect x="214" y="62" width="26" height="36" rx="5" fill="#c23a3a" stroke="#fff" stroke-width="3"/><rect x="246" y="62" width="26" height="36" rx="5" fill="#c23a3a" stroke="#fff" stroke-width="3"/></g>
</svg>`;
