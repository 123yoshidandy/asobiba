/**
 * 遊び方の図：画面と同じタイル（art.js の tileHtml）と太陽駒（sunHtml）で、小さな場面を描く
 * ui.js の renderHelp の文字列に ${pic('draw')} のように入れる（docs/help-pictures.md）
 *   場面：draw / god / auction / swap / disaster / end / score
 */

import { tileHtml, sunHtml } from './art.js';
import { TILES, POINTS, RA_TRACK, AUCTION_MAX } from './data.js';

const tile = (type, cls = '') => tileHtml(type, { cls: `mini ${cls}` });
const tiles = (types, cls = () => '') => types.map((t, i) => tile(t, cls(t, i))).join('');
const panel = (body, note = '') => `<div class="pic-panel">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(r => `<div>${r}</div>`).join('')}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const NG = '<span class="pic-mark ng" aria-hidden="true">✕</span>';

// 競りのトラック（types のあとは空きのマス。cls で印を付ける）
const track = (types, cls = () => '', length = 6) => `<span class="pic-track">${tiles(types, cls)}${'<span class="slot"></span>'.repeat(length - types.length)}</span>`;

const SCENES = {
    // 袋から1枚引いて、競りのトラックへ
    draw: () => {
        const list = ['pharaoh', 'nile', 'gold', 'temple'];
        return `<div class="pic">${panel(track(list, (t, i) => i === list.length - 1 ? 'pic-new' : ''), '競りのトラック')}${caption([
            '袋から1枚引いて右へ置く',
            `並ぶのは<b>${AUCTION_MAX}枚</b>まで`
        ])}</div>`;
    },

    // 神1枚で、トラックから1枚取る（神は取れない）
    god: () => `<div class="pic">${panel(`<span class="pic-line">${tile('god')}${arrow}${track(['nile', 'pharaoh', 'god'], t => t === 'pharaoh' ? 'picked' : t === 'god' ? 'off' : '', 3)}</span>`)}${caption([
        '神1枚で、好きなタイルを1枚',
        `トラックの${TILES.god.name}は取れない`
    ])}</div>`,

    // 競り：ラーの人の左から順に、前より大きい太陽駒を出すか見送る。ラーの人は最後
    auction: () => {
        const bid = (who, body, win = false) => `<div class="pic-bid${win ? ' pic-win' : ''}"><span>${who}</span>${body}</div>`;
        return `<div class="pic">${panel(`<div class="pic-bids">${bid('1番目', '<span class="tag pass">見送り</span>')}
            ${bid('2番目', sunHtml(5, { cls: 'small' }))}
            ${bid('ラーの人', `${sunHtml(9, { cls: 'small' })}<b>勝ち</b>`, true)}</div>`)}${caption([
            '前より大きい駒を出すか、見送る',
            'ラー宣言した人は最後'
        ])}</div>`;
    },

    // 勝った人：出した駒は中央へ、中央の駒を裏向きで受け取る
    swap: () => `<div class="pic">${panel(`<span class="pic-line">${sunHtml(9, { cls: 'small' })}${arrow}<span class="pic-labeled">${sunHtml(9, { cls: 'small' })}<span class="pic-note">中央</span></span></span>
        <span class="pic-line">${sunHtml(1, { cls: 'small' })}${arrow}<span class="pic-labeled">${sunHtml(1, { cls: 'small', down: true })}<span class="pic-note">手元（裏）</span></span></span>`)}${caption([
        'トラックのタイルは全部もらう',
        '中央の駒は、次の時代まで使えない'
    ])}</div>`,

    // 災害：内乱を取ったら、文明を2枚捨てる
    disaster: () => `<div class="pic">${panel(`<span class="pic-line">${tile('unrest')}<span class="pic-plus">＋</span>${tiles(['astronomy', 'writing', 'art'], (t, i) => i < 2 ? 'off pic-out' : '')}</span>`)}${caption([
        `${TILES.unrest.name}：${TILES.unrest.hits}を<b>2枚</b>捨てる`,
        '✕ の2枚が捨てられる'
    ])}</div>`,

    // ラーのトラック（3人なら8枚）が埋まったら、時代の終わり
    end: () => {
        const n = RA_TRACK[3];
        const slots = Array.from({ length: n }, () => `<span class="ra-slot on">${tileHtml('ra', { cls: 'micro' })}</span>`).join('');
        return `<div class="pic">${panel(`<span class="ra-track">${slots}</span>`, `ラーのトラック（3人は${n}枚）`)}${caption(['埋まったら時代の終わり'])}</div>`;
    },

    // 点の例
    score: () => {
        const row = (body, text) => `<div class="pic-srow"><span class="pic-line">${body}</span><span>${text}</span></div>`;
        return `<div class="pic">${panel(`<div class="pic-score">
            ${row(tiles(['astronomy', 'agriculture', 'religion']), `文明3種 <b>+${POINTS.civ[3]}</b>`)}
            ${row(tiles(['flood', 'nile', 'nile', 'nile']), `洪水があるので4枚で <b>+4</b>`)}
            ${row(tiles(['god', 'gold']), `${POINTS.god} + ${POINTS.gold} = <b>+${POINTS.god + POINTS.gold}</b>`)}</div>`)}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
