/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 取れる・取れないは、ルールの関数（game.js の isExposed・isAdjacent など）で決める。点は、ルールの定数（APEX_BONUS・STOCK_BONUS）から引く
 *   場面：goal / layout / free / pairs / draw / score
 */

import { cardHtml, backHtml } from './art.js';
import { cardOf, createGame, isExposed, isAdjacent, takableSlots, slotPlace, topCard, SLOTS, APEX_BONUS, STOCK_BONUS } from './game.js';

const S = 0, H = 1, D = 2, C = 3;
const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const withNote = (body, text) => `<div class="pic-card">${body}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;

// 台札のすぐ隣に取れる札が出る配りを、決まった順に探す（図に使う。毎回同じ配りになる）
function sampleGame() {
    for (let seed = 1; ; seed++) {
        const game = createGame({ seed });
        if (takableSlots(game).length >= 2) return game;
    }
}

// 3つの山を小さく描く（位置は slotPlace の式。取れる札・取れない札は、ルールの関数で決める）
function miniTri(game, { dim = false } = {}) {
    const cw = 25;
    const ch = 36;
    const pitch = cw + 2;
    const step = Math.round(ch * 0.6);
    const takable = new Set(takableSlots(game));
    const cards = game.tableau.map((card, index) => {
        if (card < 0) return '';
        const { row, x } = slotPlace(index);
        const cls = dim ? (takable.has(index) ? 'pic-on' : isExposed(game, index) ? '' : 'pic-ng') : '';
        return `<span style="position:absolute;left:${Math.round(x * pitch)}px;top:${row * step}px;z-index:${row}">${cardHtml(card, { cls })}</span>`;
    }).join('');
    return `<div class="pic-tri" style="width:${9 * pitch + cw}px;height:${3 * step + ch}px">${cards}</div>`;
}

const SCENES = {
    // 目的：台札と1つ違いの数を取る
    goal: () => {
        const top = cardOf(S, 6); // 7
        return pic(`${withNote(cardHtml(top), '台札')}${arrow}${cardHtml(cardOf(H, 5), { cls: 'pic-on' })}${cardHtml(cardOf(D, 7), { cls: 'pic-on' })}${caption(['台札と<b>数が1つ違う</b>札を取る', '上（7→8）でも下（7→6）でもよい'])}`);
    },

    // 盤の見方：上が3つの山、下が山札と台札
    layout: () => {
        const game = sampleGame();
        return pic(`${miniTri(game)}${withNote(backHtml(), '山札')}${withNote(cardHtml(topCard(game)), '台札')}${caption([`上に3つの山（${SLOTS}枚）、下に山札と台札`])}`);
    },

    // 取れる札：何にも隠れていなくて、台札と続く札だけ
    free: () => {
        const game = sampleGame();
        return pic(`${miniTri(game, { dim: true })}${withNote(cardHtml(topCard(game)), '台札')}${caption(['光っている札が、今取れる札', '薄い札は、下の2枚を取ると使える'])}`);
    },

    // 続き数：A と K もつながる
    pairs: () => {
        const tries = [
            [cardOf(D, 5), [cardOf(S, 4), cardOf(H, 6), cardOf(C, 8)]],
            [cardOf(S, 12), [cardOf(H, 11), cardOf(D, 0), cardOf(C, 1)]]
        ];
        const row = ([base, list]) => `${withNote(cardHtml(base), '台札')}${arrow}${list.map(card => withNote(cardHtml(card, { cls: isAdjacent(base, card) ? 'pic-on' : 'pic-ng' }), isAdjacent(base, card) ? '○ 取れる' : '✕')).join('')}`;
        return pic(`${tries.map(row).join('<div class="pic-break"></div>')}${caption(['6 には 5 と 7、K には Q と A', '<b>A と K はつながる</b>'])}`);
    },

    // 山札：どんな数でもめくれる
    draw: () => pic(`${withNote(backHtml(), '山札を押す')}${arrow}${withNote(cardHtml(cardOf(C, 3), { cls: 'pic-on' }), '台札になる')}${caption(['取れる札がないとき、山札を1枚めくる', 'めくった札は、どんな数でも台札になる'])}`),

    // 点：連続と頂点
    score: () => {
        const run = [cardOf(S, 4), cardOf(H, 5), cardOf(D, 6), cardOf(C, 5), cardOf(S, 4)];
        const cards = run.map((card, i) => withNote(cardHtml(card), `+${i + 1}`)).join('');
        return pic(`${cards}${caption([`連続して取ると、1・2・3…点（合計 ${run.map((_, i) => i + 1).reduce((a, b) => a + b)} 点）`, '山札をめくると、連続は 0 に戻る', `頂点を取ると、${APEX_BONUS.join('・')} 点`, `上がると、山札の残り1枚につき ${STOCK_BONUS} 点`])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
