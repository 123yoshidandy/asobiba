/**
 * 遊び方の図：画面のボードと同じ部品（art.js のボード・ダーツ・照準）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：aim（狙う）/ spread（ばらつきの円）/ board（ボードの点）/ bust（バースト）/ cricket（クリケットの印）
 * 点数は、ゲームの判定（board.js の scoreAt・aimPoint）から計算する
 */

import { boardInner, dartMarkup, aimMarkup, SEAT_MARKS } from './art.js';
import { aimPoint, scoreAt } from './board.js';

// 小さなボード。px：図の幅。extra：ボードの上に重ねる SVG の部品
function board({ px = 110, extra = '', viewBox = '-200 -200 400 400' } = {}, note = '') {
    const svg = `<svg class="board" viewBox="${viewBox}" style="width:${px}px;height:${px}px" aria-hidden="true">${boardInner()}${extra}</svg>`;
    return `<div class="pic-labeled">${svg}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
}
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const chip = (text, cls = '') => `<span class="pic-chip ${cls}">${text}</span>`;

const at = (kind, n) => aimPoint(kind, n);
const hitOf = (kind, n) => { const p = at(kind, n); return scoreAt(p.x, p.y); };

const SCENES = {
    // 狙う：照準を動かして、離したところに投げる
    aim: () => {
        const t20 = at('T', 20);
        return `<div class="pic">${panel(board({ px: 120, extra: aimMarkup(t20.x, t20.y, 0) + dartMarkup(t20.x + 4, t20.y - 3, 0) }, '狙い：トリプル20'))}${caption([
            '下半分を<b>ドラッグ</b>して狙いを動かす',
            '<b>指を離す</b>と、そこを狙って投げる'
        ])}</div>`;
    },

    // ばらつきの円：小さいときに離す
    spread: () => {
        const p = at('T', 20);
        return `<div class="pic">${panel(
            board({ px: 96, extra: aimMarkup(p.x, p.y, 56) }, '円が大きい：ばらつく') + arrow +
            board({ px: 96, extra: aimMarkup(p.x, p.y, 12) }, '円が小さい：近くに刺さる'))}${caption([
            '指を置いている間、円は<b>大きく・小さく</b>を繰り返す',
            '小さいときに離すほど、狙いに近く刺さる'
        ])}</div>`;
    },

    // ボードの点：シングル・ダブル・トリプル・ブル
    board: () => {
        const list = [['T', 20], ['D', 16], ['S', 5]].map(([k, n]) => ({ k, n, p: at(k, n), h: hitOf(k, n) }));
        const bull = scoreAt(0, 0);
        const ob = scoreAt(0, -11);
        const marks = list.map(({ p }, i) => dartMarkup(p.x, p.y, i)).join('') + dartMarkup(0, 0, 3);
        return `<div class="pic">${panel(board({ px: 130, extra: marks }))}${caption([
            ...list.map(({ h }) => `<b>${h.name}</b>：${h.points}点`),
            `<b>${ob.name}</b>：${ob.points}点　<b>${bull.name}</b>：${bull.points}点`,
            '細い外側の輪がダブル、点線の輪がトリプル'
        ])}</div>`;
    },

    // バースト：持ち点より大きい点を取ると、その番の点は無効
    bust: () => {
        const rem = 32;
        const h = hitOf('T', 20);
        const left = rem - h.points;
        return `<div class="pic">${panel(
            `<div class="pic-labeled">${chip(`残り ${rem}`)}</div>` + arrow +
            `<div class="pic-labeled">${chip(`${h.label}　${h.points}点`)}</div>` + arrow +
            `<div class="pic-labeled">${chip(`${left}（0より下）`, 'ng')}<span class="pic-note">バースト</span></div>`)}${caption([
            '引いた結果が<b>0より下</b>になると、バースト',
            `その番は無効で、残りは<b>${rem}</b>に戻る`
        ])}</div>`;
    },

    // クリケット：印は ／（1）・✕（2）・⊗（閉じた）
    cricket: () => `<div class="pic">${panel(
        `<div class="pic-labeled"><span class="mk">／</span><span class="pic-note">1回</span></div>` + arrow +
        `<div class="pic-labeled"><span class="mk">✕</span><span class="pic-note">2回</span></div>` + arrow +
        `<div class="pic-labeled"><span class="mk closed">⊗</span><span class="pic-note">3回：閉じた</span></div>`)}${caption([
        '数字は <b>20・19・18・17・16・15・ブル</b>',
        '閉じたあとに叩くと、相手が閉じていない間だけ点が入る',
        `席の印：${SEAT_MARKS.join(' ')}`
    ])}</div>`
};

export const SCENE_NAMES = Object.keys(SCENES);
export const sceneHtml = (name) => SCENES[name]();

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
