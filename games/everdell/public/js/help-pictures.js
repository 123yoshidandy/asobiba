/**
 * 遊び方の図：画面と同じ部品（カードの札・場所の札・資源とワーカーの図柄）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：place / play / free / types / season / event / haven / journey
 */

import { icon, workerIcon, cardHtml, typeChip } from './art.js';
import { CARDS, BASIC_EVENTS, JOURNEY_SPOTS } from './cards.js';
import { WORKERS_BY_SEASON, SEASON_NAMES, CITY_LIMIT } from './game.js';

const ME = 0;
const OTHER = 1;

// カードの札（画面と同じ。押せないように button を div にする）
const card = (id, opts = {}) => cardHtml(id, { ...opts, cls: `static ${opts.cls ?? ''}` })
    .replace('<button', '<div').replace(/<\/button>\s*$/, '</div>').replace(' type="button"', '');

const res = (r, n) => `<span class="res">${icon(r)}<b>${n}</b></span>`;

// 場所の札（ui.js の placeTile と同じ形）
const place = (title, { body = '', solo = false, workers = [], mark = '' } = {}) =>
    `<div class="place${mark ? ` pic-${mark}` : ''}"><span class="pl-title">${title}${solo ? '<i class="solo" title="1人だけ"></i>' : ''}</span>${body ? `<span class="pl-body"><small>${body}</small></span>` : ''}<span class="pl-workers">${workers.map(s => workerIcon(s)).join('')}</span></div>`;

const panel = (body, note = '', cls = '') => `<div class="pic-panel ${cls}">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const NG = '<span class="pic-mark ng" aria-label="置けない">✕</span>';

const prodEvent = BASIC_EVENTS.find(e => e.type === 'prod');

const SCENES = {
    // ワーカーを置く：丸の場所は1人だけ、ほかは何人でも
    place: () => `<div class="pic">
        <div class="pic-panel pic-col pic-places">
            ${place(res('twig', 3), { solo: true, workers: [OTHER] })}
            ${place(`${res('twig', 2)}${res('card', 1)}`, { workers: [OTHER, ME] })}
        </div>
        ${caption([
            `<i class="solo"></i>の場所は1人だけ。${NG}もう置けない`,
            '丸のない基本の場所は、だれかがいても置ける',
            `${workerIcon(ME)}を置くと、書かれた資源やカードを得る`
        ])}
    </div>`,

    // カードを出す：費用を払って、手札（か草原）から街へ
    play: () => `<div class="pic">
        <div class="pic-panel">
            <span class="pic-labeled">${res('twig', 2)}${res('resin', 1)}<span class="pic-note">払う</span></span>
            ${arrow}
            <span class="pic-labeled pic-card">${card('farm')}<span class="pic-note">街に出す</span></span>
        </div>
        ${caption([
            '左下が費用、右上が点',
            `街は${CITY_LIMIT}枚まで`
        ])}
    </div>`,

    // 建造物があれば、対応する住民を無料で
    free: () => `<div class="pic">
        <div class="pic-panel">
            <span class="pic-labeled pic-card">${card('farm', { badge: '<span class="mark occ">済</span>' })}<span class="pic-note">街の建造物</span></span>
            ${arrow}
            <span class="pic-labeled pic-card">${card('husband', { foot: '<span class="pic-free">無料</span>' })}<span class="pic-note">住民</span></span>
        </div>
        ${caption([
            `農場で、夫を${res('berry', CARDS.husband.cost.berry)}払わずに出せる`,
            '使った建造物には「済」の印（1枚1回）'
        ])}
    </div>`,

    // カードの色（左の帯の色と、種類の名前）
    types: () => `<div class="pic pic-types">
        ${['prod', 'dest', 'gov', 'trav', 'pros'].map(t => `<span class="pic-labeled pic-card pic-mini">${card(SAMPLE_OF_TYPE[t])}${typeChip(t)}</span>`).join('')}
    </div>`,

    // 季節ごとのワーカーの数
    season: () => `<div class="pic">
        <div class="pic-panel pic-seasons">
            ${WORKERS_BY_SEASON.map((n, i) => `<span class="pic-labeled"><span class="pic-workers">${Array.from({ length: n }, () => workerIcon(ME)).join('')}</span><span class="pic-note">${SEASON_NAMES[i]} ${n}人</span></span>`).join('')}
        </div>
        ${caption([
            '季節の準備でワーカーが増える',
            '春と秋は緑のカードがもう一度動く'
        ])}
    </div>`,

    // 行事：条件のカードがそろったら、ワーカーを置いて3点
    event: () => `<div class="pic">
        <div class="pic-panel pic-col">
            <span class="pic-row">${Array.from({ length: prodEvent.need }, (_, i) => `<span class="pic-card pic-mini">${card(['farm', 'mine', 'farm', 'generalStore'][i])}</span>`).join('')}</span>
            ${place(`${typeChip(prodEvent.type)} ${prodEvent.need}枚`, { body: `${icon('point')}3点`, workers: [ME], mark: 'ok' })}
        </div>
        ${caption([
            `緑が${prodEvent.need}枚そろった`,
            `${workerIcon(ME)}を置いて達成、3点`
        ])}
    </div>`,

    // 港：手札2枚 → 好きな資源1つ
    haven: () => `<div class="pic">
        <div class="pic-panel">
            <span class="pic-labeled"><span class="pic-row">${icon('card')}${icon('card')}</span><span class="pic-note">手札2枚</span></span>
            ${arrow}
            <span class="pic-labeled"><span class="res any">好きな資源<b>1</b></span><span class="pic-note">港</span></span>
        </div>
        ${caption(['だれでも何人でも使える'])}
    </div>`,

    // 旅：秋だけ。捨てた枚数が点
    journey: () => `<div class="pic">
        <div class="pic-panel pic-grid2">
            ${JOURNEY_SPOTS.map(n => place(`旅 ${icon('point')}${n}`, { body: `${n}枚捨てる`, solo: n !== 2 })).join('')}
        </div>
        ${caption([
            '秋だけ使える',
            `${JOURNEY_SPOTS[0]}の旅なら、手札を${JOURNEY_SPOTS[0]}枚捨てて${JOURNEY_SPOTS[0]}点`
        ])}
    </div>`
};

// 色ごとの見本のカード
const SAMPLE_OF_TYPE = { prod: 'farm', dest: 'inn', gov: 'courthouse', trav: 'ruins', pros: 'castle' };

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const scene = SCENES[node.dataset.pic];
        if (scene) node.innerHTML = scene();
    });
}
