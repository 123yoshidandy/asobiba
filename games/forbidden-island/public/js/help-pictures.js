/**
 * 遊び方の図：画面と同じ部品（島のタイル・駒・宝の印・手札のカード・水位）で、小さな場面を描く（docs/help-pictures.md）
 * 島は board.js と同じクラス（island・tile・tname・pawns）で、数マスだけのグリッドを組む
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：turn / flood / move / shore / capture / swim / escape
 */

import { treasureIcon, pawnHtml } from './board.js';
import { TILES, TREASURES, FOOLS, ACTIONS_PER_TURN, HAND_LIMIT, MAX_WATER, FLOOD_RATES } from './data.js';

const CAPTURE_CARDS = 4; // 宝に要る同じ宝のカード（game.js の決まりと同じ）
const tileId = (key) => TILES.find(t => t.key === key).id;

// タイル1枚（board.js の islandHtml と同じクラス）。state：dry・flooded・sunk。pawns：役割の key の並び
function tile(key, state = 'dry', { pawns = [], target = false, ng = false, dim = false } = {}) {
    if (state === 'sunk') return `<div class="tile sunk${ng ? ' pic-ng' : ''}">${ng ? '<span class="pic-mark ng">✕</span>' : ''}${pawns.map(r => pawnHtml(r, 'pic-ghost')).join('')}</div>`;
    const t = TILES[tileId(key)];
    const mark = t.treasure !== null ? treasureIcon(t.treasure) : '';
    const cls = ['tile', state, target ? 'target' : '', t.treasure !== null ? 'temple' : '', t.id === FOOLS ? 'fools' : '', dim ? 'pic-dim' : ''].filter(Boolean).join(' ');
    return `<div class="${cls}">${mark}<span class="tname">${t.name}</span><span class="pawns">${pawns.map(r => pawnHtml(r)).join('')}</span>${ng ? '<span class="pic-mark ng">✕</span>' : ''}</div>`;
}
// 数マスの島（rows：タイルの HTML の行。null は海）
const island = (rows) => `<div class="island pic-island" style="grid-template-columns:repeat(${rows[0].length}, var(--cell));grid-template-rows:repeat(${rows.length}, var(--cell))" aria-hidden="true">${
    rows.flat().map(cell => cell ?? '<span></span>').join('')}</div>`;

// ui.js の cardHtml と同じ形の手札のカード
const card = (k) => `<span class="card tr" style="--tc:${TREASURES[k].color}">${treasureIcon(k)}</span>`;
const heliCard = '<span class="card sp heli">ヘリ</span>';
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const step = (n, body) => `<div class="pic-step"><span class="pic-num">${n}</span>${body}</div>`;

const SCENES = {
    // 手番の流れ：アクション3回まで → 宝のカード2枚 → 浸水（水位の枚数）
    turn: () => row(`<div class="pic-flow">
        ${step(1, `<b>アクション×${ACTIONS_PER_TURN}</b>まで`)}
        ${step(2, `${card(0)}${card(3)} <b>2枚引く</b>`)}
        ${step(3, '<b>浸水</b>')}
    </div><div class="pic-water" aria-hidden="true">${FLOOD_RATES.slice(1, MAX_WATER).map((n, i) => `<span class="${i + 1 === 2 ? 'on' : ''}"><small>${i + 1}</small>${n}</span>`).join('')}<span class="skull"><small>${MAX_WATER}</small>☠</span></div>${caption([
        '上の段は水位、下の段は浸水のカードの枚数',
        `水位2なら${FLOOD_RATES[2]}枚めくる。手札は${HAND_LIMIT}枚まで`
    ])}`, 'pic-stack'),

    // 浸水：めくられるたびに、乾いた → 浸水 → 沈む
    flood: () => row(`<div class="pic-pair">${island([[tile('forest')]])}${arrow}${island([[tile('forest', 'flooded')]])}${arrow}${island([[tile('forest', 'sunk')]])}</div>${caption([
        '浸水のカードでめくられた場所は、乾いた → 浸水 → 沈む',
        '沈んだ場所は島から消える'
    ])}`, 'pic-stack'),

    // 移動：上下左右のとなりへ。沈んだ場所と斜めには行けない
    move: () => row(`${island([
        [tile('dunes', 'dry', { dim: true }), tile('marsh', 'dry', { target: true }), tile('cliffs', 'dry', { ng: true, dim: true })],
        [tile('lagoon', 'dry', { target: true }), tile('observatory', 'dry', { pawns: ['pilot'] }), tile('phantom', 'flooded', { target: true })],
        [tile('hollow', 'dry', { dim: true }), tile('bridge', 'sunk', { ng: true }), tile('watchtower', 'dry', { dim: true })]
    ])}${caption([
        '<b>金の枠</b>：上下左右のとなり。浸水した場所にも入れる',
        '<b>✕</b>：沈んだ場所・斜め（探検家は斜めも行ける）'
    ])}`),

    // 補強：自分の場所か、となりの浸水した場所を乾かす
    shore: () => row(`<div class="pic-pair">${island([[tile('observatory', 'dry', { pawns: ['engineer'] }), tile('phantom', 'flooded', { target: true })]])}${arrow}${island([[tile('observatory', 'dry', { pawns: ['engineer'] }), tile('phantom')]])}</div>${caption([
        '浸水した場所を、乾いた面に戻す（沈んだ場所は戻せない）',
        '技師は1アクションで2か所'
    ])}`, 'pic-stack'),

    // 獲得：宝の神殿で、同じ宝のカード4枚 → 宝
    capture: () => row(`${island([[tile('moon', 'dry', { pawns: ['explorer'] })]])}<div class="pic-cap">
        <div>${Array.from({ length: CAPTURE_CARDS }, () => card(0)).join('')} ${arrow} <span class="pic-big">${treasureIcon(0)}</span></div>
        <div>${TREASURES[0].name}の印の場所で、同じ宝のカード${CAPTURE_CARDS}枚を捨てる</div>
        <div>渡すときは、同じ場所に集まる（伝令はどこからでも）</div>
    </div>`),

    // 沈んだとき：駒はとなりへ泳いで逃げる
    swim: () => row(`<div class="pic-pair">${island([[tile('forest', 'sunk', { pawns: ['diver'] }), tile('lagoon')]])}${arrow}${island([[tile('forest', 'sunk'), tile('lagoon', 'dry', { pawns: ['diver'] })]])}</div>${caption([
        '駒のいる場所が沈んだら、となりへ泳ぐ',
        '逃げ先がなければ負け'
    ])}`, 'pic-stack'),

    // 勝ち：宝4つ・全員が発着場・ヘリのカード
    escape: () => row(`${island([[tile('fools', 'dry', { pawns: ['pilot', 'engineer', 'explorer', 'diver'] })]])}<div class="pic-cap">
        <div><span class="pic-treasures">${TREASURES.map((_, k) => treasureIcon(k)).join('')}</span> ＋ ${heliCard}</div>
        <div><b>勝ち</b>：宝4つ・全員が発着場・ヘリのカードを使う</div>
        <div><b>負け</b>：発着場が沈む・水位が☠に届く など</div>
    </div>`)
};

export const pic = (name) => SCENES[name]();
