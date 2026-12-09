/**
 * 遊び方の図：盤と同じ部品（起床時間の段・行動の場所と枠・畑とブドウ・ブドウとワインのマス・注文カード）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：wake / age / place / plant / harvest / make / fill
 */

import { sym } from './art.js';
import { CARDS, VINE_TYPES, WAKE_ROWS, ACTION, STRUCTURE, FIELD_MAX, CELLAR_CAP, WINE_MIN, vineValue, orderText } from './cards.js';

// ui.js の COLORS と同じ（ui.js は読み込むと画面を作り始めるので、ここに写す）
const COLORS = ['#e8b23a', '#5b95e0', '#5fb35a', '#c07ae0', '#ee8640', '#e5e2da'];

// ui.js の valueBadges・vineShort と同じ（ブドウの価値の丸と、短い名前）
const vine = (type) => VINE_TYPES.find(v => v.type === type);
const valueBadges = (card) => `${card.red ? `<i class="vb r">${card.red}</i>` : ''}${card.white ? `<i class="vb w">${card.white}</i>` : ''}`;
const vineShort = (card) => card.name.replace('・ブラン', '').slice(0, 4);
const vineChip = (card) => `<span class="vine">${valueBadges(card)}${vineShort(card)}</span>`;

// ui.js の estateHtml の畑と同じ形
const field = (max, vines, extra = '') => {
    const sum = vines.reduce((s, v) => s + vineValue(v), 0);
    return `<div class="field ${extra}"><div class="f-head"><span>畑${max}</span><span class="f-sum">${sum}/${max}</span></div><div class="f-vines">${vines.map(vineChip).join('')}</div></div>`;
};

// ui.js の estateHtml のブドウとワインのマス（1〜9。lo〜hi の外は斜線）
// from：熟成の前の価値（点線の枠）
const cellarRow = (label, cls, on, lo = 1, hi = 9, from = []) => `<span class="cl">${label}</span>${Array.from({ length: 9 }, (_, i) => {
    const v = i + 1;
    return `<i class="cc ${cls}${on.includes(v) ? ' on' : ''}${from.includes(v) ? ' pic-from' : ''}${v < lo || v > hi ? ' off' : ''}">${v}</i>`;
}).join('')}`;
const cellar = (rows) => `<div class="cellar">${rows.join('')}</div>`;
// マス1つ（醸造の式に使う）
const chip = (cls, v) => `<i class="cc ${cls} on pic-chip">${v}</i>`;

// ui.js の tileHtml と同じ形（行動の場所。slots：置いた人の席、grande：大きいワーカーの席）
const slot = (seat, bonus) => `<span class="slot${bonus ? ' bonus' : ''}${seat !== null ? ' on' : ''}" style="--c:${seat !== null ? COLORS[seat] : 'transparent'}">${seat !== null ? sym('s-worker') : bonus ? '★' : ''}</span>`;
const tile = (id, slots, grande = []) => {
    const a = ACTION[id];
    return `<div class="tile ${a.season}"><span class="t-name">${a.name}</span><span class="t-text">${a.text}${a.bonusText ? `<em>★${a.bonusText}</em>` : ''}</span><span class="slots">${slots.map((seat, i) => slot(seat, i === 0 && a.bonusText)).join('')}${grande.map(seat => `<span class="slot on grande" style="--c:${COLORS[seat]}">${sym('s-grande')}</span>`).join('')}</span></div>`;
};

// ui.js の wakeHtml の段と同じ形
const wake = (i, seat = null) => `<div class="wake${seat !== null ? ' taken' : ''}"><span class="w-num">${i + 1}</span><span class="w-label">${WAKE_ROWS[i].label}</span><span class="w-who">${seat !== null ? `<span class="slot on" style="--c:${COLORS[seat]}">${sym('s-worker')}</span>` : ''}</span></div>`;

// ui.js の cardHtml の注文カードと同じ形
const ORDER_CLASS = { red: 'r', white: 'w', blush: 'b', sparkling: 's' };
const orderCard = (card) => `<div class="card order-card"><div class="c-head">${card.wines.map(w => `<i class="wb ${ORDER_CLASS[w.kind]}">${w.min}</i>`).join('')}<b>注文</b></div><div class="c-text">${orderText(card)} → ${card.vp}点${card.residual ? `・残りの収入+${card.residual}` : ''}</div></div>`;

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const panel = (body, note = '') => { const board = `<div class="pic-panel">${body}</div>`; return note ? `<div class="pic-labeled">${board}<span class="pic-note">${note}</span></div>` : board; };
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const NG = '<span class="pic-mark ng" aria-label="植えられない">✕</span>';

const SCENES = {
    // 春：起床時間の段を選ぶ。上ほど先に動け、下ほどおまけがよい
    wake: () => row(`${panel(`<div class="pic-wakes">${wake(0, 0)}${wake(3)}${wake(WAKE_ROWS.length - 1, 1)}</div>`)}${caption([
        '黄は1の段：夏も冬も最初に動ける（おまけなし）',
        `青は${WAKE_ROWS.length}の段：動くのは後、おまけは${WAKE_ROWS.at(-1).label}`
    ])}`, 'pic-col'),

    // 年の終わり：ブドウとワインの価値が1上がる。ワインは地下室の大きさまで
    age: () => row(`${panel(cellar([
        cellarRow('赤ブドウ', 'gr', [4], 1, 9, [3]),
        cellarRow('赤ワイン', 'wr', [CELLAR_CAP.small], 1, CELLAR_CAP.small)
    ]), '点線の枠が年の終わりの前')}${caption([
        'ブドウ 3 → 4',
        `はじめの地下室は${CELLAR_CAP.small}まで。ワインは${CELLAR_CAP.small}のまま`
    ])}`, 'pic-col'),

    // 行動の場所：最初の枠はおまけ付き。大きいワーカーは埋まった場所にも置ける
    place: () => row(`${panel(`<div class="pic-tiles">${tile('plant', [0, 1], [2])}</div>`, '3〜4人なら枠は2つ')}${caption([
        '黄は★の枠：もう1本植えられる',
        '緑は大きいワーカー：埋まっていても置ける'
    ])}`),

    // 植える：畑の上限を超えないように
    plant: () => {
        const max = FIELD_MAX[0];
        const have = [vine('syrah'), vine('pinot')];
        const sum = have.reduce((s, v) => s + vineValue(v), 0);
        const big = vine('cabernet');
        return row(`${panel(`${field(max, have)}<span class="pic-ng">${vineChip(big)}${NG}</span>`)}${caption([
            `畑${max}に${sum}まで植えてある`,
            `${big.name}（${vineValue(big)}）は ${sum}＋${vineValue(big)} = ${sum + vineValue(big)} で超える`,
            `${STRUCTURE.trellis.name}・${STRUCTURE.irrigation.name}が要るブドウもある`
        ])}`);
    },

    // 収穫：畑の赤の合計・白の合計で、赤ブドウと白ブドウを1つずつ
    harvest: () => {
        const have = [vine('syrah'), vine('pinot')];
        const red = have.reduce((s, v) => s + v.red, 0);
        const white = have.reduce((s, v) => s + v.white, 0);
        return row(`${panel(field(FIELD_MAX[0], have))}${arrow}${panel(cellar([cellarRow('赤ブドウ', 'gr', [red]), cellarRow('白ブドウ', 'gw', [white])]))}${caption([
            `赤 ${have.map(v => v.red).join('＋')} = ${red}、白 ${have.map(v => v.white).join('＋')} = ${white}`
        ])}`, 'pic-col');
    },

    // 醸造：赤・白はそのまま、ブラッシュとスパークリングは合計（地下室が要る）
    make: () => row(`<div class="pic-recipes">
<div class="pic-recipe">${chip('gr', 3)}${arrow}${chip('wr', 3)}<span class="pic-note">赤ワイン（同じ価値）</span></div>
<div class="pic-recipe">${chip('gr', 3)}＋${chip('gw', 2)}${arrow}${chip('wb', 5)}<span class="pic-note">ブラッシュ（${STRUCTURE.medium.name}・${WINE_MIN.blush}以上）</span></div>
<div class="pic-recipe">${chip('gr', 4)}＋${chip('gr', 2)}＋${chip('gw', 1)}${arrow}${chip('ws', 7)}<span class="pic-note">スパークリング（${WINE_MIN.sparkling}以上）</span></div>
</div>${caption([`スパークリングは${STRUCTURE.large.name}が要る`])}`, 'pic-col'),

    // 注文：書かれたワイン（その価値以上）を出して、点と残りの収入
    fill: () => {
        const card = CARDS.find(c => c.deck === 'order' && orderText(c) === '赤3＋白1');
        return row(`${panel(orderCard(card))}${panel(cellar([cellarRow('赤ワイン', 'wr', [3]), cellarRow('白ワイン', 'ww', [2])]))}${caption([
            '赤3と白2を出す（白は1以上ならよい）',
            `${sym('s-star')} ${card.vp}点と、残りの収入 +${card.residual}`
        ])}`, 'pic-col');
    }
};

export const pic = (name) => SCENES[name]();
