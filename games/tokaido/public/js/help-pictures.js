/**
 * 遊び方の図：盤と同じ部品（道の .node・.road、こま、souvenirCard などの札）で、小さな場面を描く
 * ui.js の renderHelp の文字列の中に ${pic('…')} で入れる（docs/help-pictures.md）
 *   場面：move / inn / souvenir / panorama / meal / temple
 * マスと札の図柄の symbol は、ページの #symbols（ui.js が入れる）を使う
 */

import { SPACE_COLORS, souvenirCard, panoramaCard, mealCard, icon } from './art.js';
import { PANORAMAS, ACHIEVEMENT_POINTS, MEAL_POINTS, TEMPLE_RANK_POINTS, COLORS, INN_NAMES } from './data.js';
import { souvenirPoints, templeRankPoints } from './scoring.js';

const STEP = 56;
const BLUE = COLORS[0], RED = COLORS[1], GREEN = COLORS[2];

// 道の切れ端（ui.js の renderBoard と同じ描き方を、横1列にしたもの）
// spaces：マスの種類（'inn' は宿場）。pawns：[マスの番号, 色, 先頭（金の縁）か]。rings：行けるマス。ng：✕のマス
function road(spaces, { pawns = [], rings = [], ng = [], inn = 1 } = {}) {
    const pts = spaces.map((_, k) => ({ x: 28 + k * STEP, y: 30 }));
    const width = 56 + STEP * (spaces.length - 1);
    const line = `M${pts.map(p => `${p.x} ${p.y}`).join(' L')}`;
    const nodes = spaces.map((type, k) => {
        const p = pts[k];
        const ring = rings.includes(k);
        if (type === 'inn') {
            return `<g class="node" transform="translate(${p.x} ${p.y})">${ring ? '<rect class="ring" x="-27" y="-27" width="54" height="54" rx="12"/>' : ''}
                <rect x="-24" y="-22" width="48" height="44" rx="8" fill="${SPACE_COLORS.inn}"/>
                <use href="#i-inn" x="-10" y="-19" width="20" height="20" class="glyph"/><text x="0" y="15" class="inn-label">${INN_NAMES[inn]}</text></g>`;
        }
        return `<g class="node" transform="translate(${p.x} ${p.y})">${ring ? '<circle class="ring" r="25"/>' : ''}
            <circle r="21" fill="${SPACE_COLORS[type]}"/><use href="#i-${type}" x="-12" y="-12" width="24" height="24" class="glyph"/></g>`;
    }).join('');
    const marks = ng.map(k => `<path class="pic-ng" d="M${pts[k].x - 9} ${pts[k].y - 9}l18 18M${pts[k].x + 9} ${pts[k].y - 9}l-18 18"/>`).join('');
    const tokens = pawns.map(([k, color, mover], i) => {
        const same = pawns.slice(0, i).filter(([j]) => j === k).length;
        return `<g class="token${mover ? ' mover' : ''}" transform="translate(${pts[k].x - 12 + same * 13} ${pts[k].y - 22})"><circle r="8" fill="${color}"/></g>`;
    }).join('');
    return `<svg class="pic-road" viewBox="0 -2 ${width} 60" width="${Math.round(width * 0.92)}" height="${Math.round(60 * 0.92)}" aria-hidden="true">
        <path class="road" d="${line}"/><path class="road-line" d="${line}"/>${nodes}${marks}${tokens}</svg>`;
}

const pawn = (color) => `<svg class="pic-pawn" viewBox="-10 -10 20 20" aria-hidden="true"><g class="token"><circle r="8" fill="${color}"/></g></svg>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(r => `<div>${r}</div>`).join('')}</div>`;
const NG = '<span class="pic-mark ng" aria-label="できない">✕</span>';

const SCENES = {
    // いちばん後ろの旅人が、先の空いたマスへ好きなだけ進む
    move: () => `<div class="pic pic-stack">${road(['farm', 'temple', 'village', 'paddy', 'spring'], {
        pawns: [[0, BLUE, true], [2, RED]], rings: [1, 3, 4]
    })}${caption([
        `${pawn(BLUE)} いちばん後ろの旅人が動く`,
        '先の空いたマス（金の輪）なら、どこへでも',
        `${pawn(RED)} のいるマスには止まれない`
    ])}</div>`,

    // 宿場は追い越せない。全員がそろうまで待つ
    inn: () => `<div class="pic pic-stack">${road(['sea', 'encounter', 'inn', 'mountain'], {
        pawns: [[1, GREEN, true], [2, BLUE], [2, RED]], rings: [2], ng: [3]
    })}${caption([
        '宿場は追い越せない（✕）',
        '全員がそろうまで待ち、最後に着いた人から出発'
    ])}</div>`,

    // 土産：種類の違う組で 1・3・5・7点
    souvenir: () => {
        const cards = ['koma', 'manju', 'haori', 'netsuke'];
        const gains = cards.map((_, i) => souvenirPoints(cards.slice(0, i + 1)) - souvenirPoints(cards.slice(0, i)));
        return `<div class="pic pic-stack"><div class="pic-cards">${cards.map((id, i) => `<div class="pic-labeled">${souvenirCard(id)}<span class="pic-note">+${gains[i]}点</span></div>`).join('')}</div>${caption([
            `違う種類4枚の組で ${gains.join('+')} = <b>${souvenirPoints(cards)}点</b>`,
            '同じ種類の2枚目は、新しい組の1枚目（1点）'
        ])}</div>`;
    },

    // 景色：1枚目から順に。点は札の番号。最初に完成させた人は +3
    panorama: () => {
        const n = PANORAMAS.mountain.size;
        const values = Array.from({ length: n }, (_, i) => i + 1);
        return `<div class="pic pic-stack"><div class="pic-cards">${values.map(v => panoramaCard('mountain', v)).join('')}</div>${caption([
            `山の景色は全${n}枚：${values.join('+')} = <b>${values.reduce((a, b) => a + b, 0)}点</b>`,
            `最初に完成させた人は、さらに <b>+${ACHIEVEMENT_POINTS}点</b>`
        ])}</div>`;
    },

    // 宿場の食事：どれも6点。同じ料理は2度食べられない
    meal: () => `<div class="pic"><div class="pic-cards">${mealCard('dango:1')}${mealCard('tempura:1')}<div class="pic-ng-card">${mealCard('nigirimeshi:1', { cls: 'disabled' })}${NG}</div></div>${caption([
        `どれも <b>${MEAL_POINTS}点</b>。1つ買える`,
        '食べた料理（✕）は、もう買えない'
    ])}</div>`,

    // 寺の寄付の順位
    temple: () => {
        const donations = [4, 2, 2, 1];
        const colors = [BLUE, RED, GREEN, COLORS[3]];
        const points = templeRankPoints(donations);
        return `<div class="pic"><div class="pic-rank">${donations.map((d, i) => `<span>${pawn(colors[i])}<span>${icon('coin')}${d}文</span><b>${points[i]}点</b></span>`).join('')}</div>${caption([
            `寄付の多い順に ${TEMPLE_RANK_POINTS.slice(0, 3).join('・')}点`,
            `同じ額は同じ点。ほかの寄付した人は ${TEMPLE_RANK_POINTS[3]}点`
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
