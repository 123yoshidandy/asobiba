/**
 * 遊び方の図：画面と同じ部品（地図・兵・建物・カード・印の丸・陣営の紋）で、小さな場面を描く（docs/help-pictures.md）
 * 地図は本物の BoardView で描き（場面に関わる空き地だけ中身を入れる）、viewBox で一部だけを切り取る
 * 遊び方は index.html に直書きなので、[data-pic] の中に renderHelpPictures(root) で描く（ui.js の初期化で1回）
 *   場面：rule / move / battle / ambush / craft / dominance / decree
 */

import BoardView from './board-view.js';
import { CLEARINGS, CARDS, DECREE, DECREE_NAMES, FACTION_INFO } from './data.js';
import { cardHtml, suitDot, emblemSvg, FACTION_COLORS } from './art.js';

// 空き地の中身（BoardView の view.map の1つ）
const clearing = (id, { ruler = null, buildings = [], warriors = {}, tokens = [] } = {}) => ({
    id, ruler, buildings, warriors, tokens, ruin: false, slots: Math.max(CLEARINGS[id].slots - (CLEARINGS[id].ruin ? 1 : 0), buildings.length)
});

// 地図の一部（box：切り取る範囲 "x y w h"。map：中身を描く空き地。width：表示の幅 px）
function map(box, list, width, { from = null, to = null } = {}) {
    const holder = document.createElement('div');
    const view = new BoardView(holder);
    const marks = {};
    if (from !== null) marks[from] = 'from';
    view.render({ map: list }, { clearings: new Set(), forests: new Set() }, marks);
    const svg = view.svg;
    svg.setAttribute('viewBox', box);
    // .board は画面いっぱいの大きさの決まりを持つので、図では pic-map だけにする
    svg.setAttribute('class', 'pic-map');
    svg.removeAttribute('role');
    svg.removeAttribute('aria-label');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', width);
    if (to !== null) {
        // 行き先の空き地に金の輪（光る輪と同じ色。動きは付けない）
        const ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        ring.setAttribute('r', 73);
        ring.setAttribute('class', 'pic-ring');
        svg.querySelector(`[data-clearing="${to}"]`)?.prepend(ring);
    }
    return svg.outerHTML;
}

const cardOf = (key) => CARDS.find(c => c.key === key).id;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const name = (f) => `${emblemSvg(f, 18)}${FACTION_INFO[f].name}`;
const die = (n, who) => `<span class="pic-die" style="--fc:${FACTION_COLORS[who]}">${n}</span>`;
const piece = (f, n) => `<span class="pic-w" style="background:${FACTION_COLORS[f]}">${n}</span>`;

// 場面で使う空き地（id）。9 と 12 は道でつながっている
const C9 = 8;
const C12 = 11;

const SCENES = {
    // 支配：兵と建物の合計が一番多い陣営。外側の色の輪
    rule: () => row(`${map('220 400 160 160', [clearing(C12, {
        ruler: 'marquise', buildings: [{ faction: 'marquise', kind: 'sawmill' }], warriors: { marquise: 2, eyrie: 1 }
    })], 120)}${caption([
        `${piece('marquise', 2)}＋製材所 = 3 &gt; ${piece('eyrie', 1)}`,
        `${name('marquise')}が<strong>支配</strong>（外側の色の輪）`
    ])}`),

    // 移動：移動元か移動先のどちらかを支配していれば動ける
    move: () => row(`${map('15 292 372 266', [
        clearing(C9, { ruler: 'eyrie', warriors: { eyrie: 3 } }),
        clearing(C12, { ruler: 'marquise', warriors: { marquise: 1 } })
    ], 230, { from: C9, to: C12 })}${caption([
        `9 を支配 ${arrow} 12（金の輪）へ何体でも`
    ])}`, 'pic-stack'),

    // 戦闘：4面のサイコロ2つ。攻撃側が大きい目、守り手が小さい目
    battle: () => row(`${map('220 400 160 160', [clearing(C12, {
        ruler: 'marquise', buildings: [{ faction: 'marquise', kind: 'sawmill' }], warriors: { marquise: 1, eyrie: 2 }
    })], 120)}${caption([
        `${die(3, 'eyrie')}${die(1, 'marquise')} 攻める${FACTION_INFO.eyrie.name}は大きい 3`,
        `でも兵が ${piece('eyrie', 2)} なので<strong>2打撃</strong>：兵1と製材所（<strong>+1点</strong>）`,
        `守る側は小さい 1 ${arrow} 鷲の兵が1体減る`
    ])}`),

    // 待ち伏せ：空き地の印に合えば、サイコロの前に2打撃
    ambush: () => row(`${cardHtml(cardOf('ambush-fox'), { cls: 'pic-card' })}${caption([
        `守り手は ${suitDot('fox')} の空き地なら、キツネか鳥の待ち伏せを出せる`,
        `${arrow} サイコロの前に <strong>2打撃</strong>`
    ])}`),

    // 工作：カードの左下の印の数だけ、合う印の空き地の工作の駒を使う
    craft: () => row(`${cardHtml(cardOf('protection-racket'), { cls: 'pic-card' })}${caption([
        `左下の印 ${suitDot('rabbit')}${suitDot('rabbit')}`,
        `${arrow} ウサギの空き地の工房などを <strong>2つ</strong> 使う`,
        'アイテムを作って、上の点をもらう'
    ])}`),

    // 支配のカード：その印の空き地を3つ支配していれば勝ち
    dominance: () => row(`${cardHtml(cardOf('dominance-mouse'), { cls: 'pic-card' })}${caption([
        `鳥の歌の初めに ${suitDot('mouse')}${suitDot('mouse')}${suitDot('mouse')} の空き地を <strong>3つ支配</strong> ${arrow} 勝ち`,
        `鳥の支配なら、対角の隅を2つ`
    ])}`),

    // 鷲の布告：4列を左から順に全部
    decree: () => row(`<div class="pic-decree">${DECREE.map((d, i) => `<div class="pic-col"><b>${DECREE_NAMES[d]}</b>${[['fox'], ['rabbit', 'bird'], ['mouse'], ['bird']][i].map(suitDot).join('')}</div>`).join(`<span class="pic-arrow" aria-hidden="true">→</span>`)}</div>${caption([
        '左から順に、カードの印に合う空き地で<strong>全部</strong>実行',
        'できないと<strong>混乱</strong>（失点・布告を捨てる）'
    ])}`, 'pic-stack')
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const scene = SCENES[node.dataset.pic];
        if (scene) node.outerHTML = scene();
    });
}
