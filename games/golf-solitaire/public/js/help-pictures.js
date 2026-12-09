/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 取れる・取れないは、ルールの関数（game.js の takableColumns・isAdjacent など）で決める。点・枚数は、ルールの定数から引く
 *   場面：goal / layout / free / pairs / draw / score
 */

import { cardHtml, backHtml } from './art.js';
import { cardOf, createGame, isAdjacent, takableColumns, topCard, COLUMNS, COLUMN_SIZE, TABLEAU_SIZE, HOLES, ROUND_PAR } from './game.js';

const S = 0, H = 1, D = 2, C = 3;
const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const withNote = (body, text) => `<div class="pic-card">${body}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;

// 捨て札のすぐ隣に取れる札が出る配りを、決まった順に探す（図に使う。毎回同じ配りになる）
function sampleGame() {
    for (let seed = 1; ; seed++) {
        const game = createGame({ seed });
        if (takableColumns(game).length >= 2) return game;
    }
}

// 7列を小さく描く（取れる札・取れない札は、ルールの関数で決める）
function miniBoard(game, { dim = false } = {}) {
    const cw = 26;
    const ch = 38;
    const pitch = cw + 3;
    const step = 12;
    const takable = new Set(takableColumns(game));
    const cards = game.columns.map((column, col) => column.map((card, row) => {
        const bottom = row === column.length - 1;
        const cls = dim ? (bottom ? (takable.has(col) ? 'pic-on' : '') : 'pic-ng') : '';
        return `<span style="position:absolute;left:${col * pitch}px;top:${row * step}px;z-index:${row}">${cardHtml(card, { cls })}</span>`;
    }).join('')).join('');
    return `<div class="pic-board" style="width:${(COLUMNS - 1) * pitch + cw}px;height:${(COLUMN_SIZE - 1) * step + ch}px">${cards}</div>`;
}

const SCENES = {
    // 目的：捨て札と1つ違いの数を取る
    goal: () => {
        const top = cardOf(S, 6); // 7
        return pic(`${withNote(cardHtml(top), '捨て札')}${arrow}${cardHtml(cardOf(H, 5), { cls: 'pic-on' })}${cardHtml(cardOf(D, 7), { cls: 'pic-on' })}${caption(['捨て札と<b>数が1つ違う</b>札を取る', '上（7→8）でも下（7→6）でもよい'])}`);
    },

    // 盤の見方：上が7列、下が山札と捨て札
    layout: () => {
        const game = sampleGame();
        return pic(`${miniBoard(game)}${withNote(backHtml(), '山札')}${withNote(cardHtml(topCard(game)), '捨て札')}${caption([`上に${COLUMNS}列（${TABLEAU_SIZE}枚）、下に山札と捨て札`, '残った場札の枚数が点'])}`);
    },

    // 取れる札：各列の一番下で、捨て札と続く札だけ
    free: () => {
        const game = sampleGame();
        return pic(`${miniBoard(game, { dim: true })}${withNote(cardHtml(topCard(game)), '捨て札')}${caption(['光っている札が、今取れる札', '列の奥の札は、手前を取ると使える'])}`);
    },

    // 続き数：A と K は、設定でつなげる
    pairs: () => {
        const rows = [
            [cardOf(D, 5), [cardOf(S, 4), cardOf(H, 6), cardOf(C, 8)], false],
            [cardOf(S, 12), [cardOf(H, 11), cardOf(D, 0), cardOf(C, 1)], false],
            [cardOf(S, 12), [cardOf(H, 11), cardOf(D, 0)], true]
        ];
        const row = ([base, list, wrap]) => `${withNote(cardHtml(base), wrap ? '捨て札（A K つなぐ）' : '捨て札')}${arrow}${list.map(card => {
            const ok = isAdjacent(base, card, wrap);
            return withNote(cardHtml(card, { cls: ok ? 'pic-on' : 'pic-ng' }), ok ? '○ 取れる' : '✕');
        }).join('')}`;
        return pic(`${rows.map(row).join('<div class="pic-break"></div>')}${caption(['6 には 5 と 7、K には Q だけ', '<b>初めは A と K はつながらない</b>。設定で入れると、K に A も取れる'])}`);
    },

    // 山札：どんな数でもめくれる
    draw: () => pic(`${withNote(backHtml(), '山札を押す')}${arrow}${withNote(cardHtml(cardOf(C, 3), { cls: 'pic-on' }), '捨て札になる')}${caption(['取れる札がないとき、山札を1枚めくる', 'めくった札は、どんな数でも捨て札になる', 'めくり直しはない'])}`),

    // 点：残った枚数。ラウンドは9ホールの合計
    score: () => {
        const left = [cardOf(S, 8), cardOf(H, 2), cardOf(D, 11)];
        const cards = left.map(card => cardHtml(card)).join('');
        return pic(`${withNote(`<span class="pic-row">${cards}</span>`, `残り ${left.length} 枚 = ${left.length} 点`)}${caption([`全部取れば 0 点。少ないほどよい`, `ラウンドは ${HOLES} ホールの合計で、${ROUND_PAR} 点以下なら勝ち`])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
