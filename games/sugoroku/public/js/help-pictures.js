/**
 * 遊び方の図：画面と同じマス（board-view.js の cellHtml）・駒・サイコロ（art.js）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：turn / effects / choice / goal / boards
 * 文言の数字は boards.js の関数（landing・describeOption など）から計算する
 */

import { dieSvg, tokenHtml, iconSvg } from './art.js';
import { BOARDS, landing, goalIndex, describeFx, describeOption } from './boards.js';
import { cellHtml } from './board-view.js';

const panel = (body, note = '') => `<div class="pic-panel">${note ? `<span class="pic-note">${note}</span>` : ''}${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

// マスを横に並べる。tokens：[{ seat, at }]（at は cells の何番目か）、ghost：薄い印を付けるマス
function strip(cells, { tokens = [], ghost = null, goalAt = null } = {}) {
    return `<div class="pic-strip">${cells.map((cell, i) => {
        const here = tokens.filter(t => t.at === i).map(t => tokenHtml(t.seat)).join('');
        const html = cellHtml(cell.cell, cell.index, { start: cell.start, goal: i === goalAt });
        return html.replace(/<\/div>\s*<\/div>\s*$/, `</div>${here}${ghost === i ? '<span class="pic-ghost" aria-hidden="true"></span>' : ''}</div>`);
    }).join('')}</div>`;
}

const plain = (index) => ({ cell: { name: '', icon: ['cookie', 'candy', 'donut', 'cake', 'jelly', 'pudding'][index % 6] }, index });
const real = (board, index) => ({ cell: board.cells[index], index });

const SCENES = {
    // サイコロの目の数だけ進む
    turn: () => {
        const cells = [3, 4, 5, 6, 7, 8].map(plain);
        return `<div class="pic pic-stack">${panel(`<div class="pic-row"><span class="pic-die">${dieSvg(4)}</span><span class="pic-arrow">→</span>${strip(cells, { tokens: [{ seat: 1, at: 0 }], ghost: 4 })}</div>`, '4が出たら、4マス進む')}
            ${caption(['出た目の数だけ、駒が1マスずつ進む', '止まったマスに効果があれば、すぐに起きる', 'そのあと、次の人の番'])}</div>`;
    },

    // マスの効果の種類（東海道の本物のマス）
    effects: () => {
        const board = BOARDS.tokaido;
        const picks = [7, 10, 20, 14, 3, 30].map(i => real(board, i));
        const rows = picks.map(p => `<div class="pic-lrow"><span class="pic-mini">${cellHtml(p.cell, p.index)}</span><span>${describeFx(p.cell.fx)}</span></div>`);
        return `<div class="pic">${panel(`<div class="pic-lower">${rows.join('')}</div>`, 'マスの下の文字が、効果')}${caption([
            '<b>+3</b>：進む　<b>-3</b>：戻る',
            '<b>ふりだし</b>：スタートへ戻る',
            '<b>休み</b>：次の番を飛ばす',
            '<b>もう1回</b>：続けて振れる　<b>ワープ</b>：決まったマスへ飛ぶ'
        ])}</div>`;
    },

    // 選ぶマス：2つの項目から1つ
    choice: () => {
        const board = BOARDS.tokaido;
        const at = 6;
        const fx = board.cells[at].fx;
        const buttons = fx.options.map((opt, i) =>
            `<span class="pic-opt ${i === 0 ? 'primary' : 'secondary'}"><b>${opt.label}</b><small>${describeOption(opt)}</small></span>`).join('');
        return `<div class="pic pic-stack">${panel(`<div class="pic-row"><span class="pic-mini">${cellHtml(board.cells[at], at)}</span><span class="pic-opts">${buttons}</span></div>`, '「えらぶ」のマスに止まると')}
            ${caption(['2つから1つを選ぶ', '近道は、進めても<b>休み</b>が付くことがある', '進むマス数と、休みの回数を比べて決める'])}</div>`;
    },

    // ゴールの決まり：ゴールの2マス手前から5が出たとき
    goal: () => {
        const board = BOARDS.sweets;
        const goal = goalIndex(board);
        const cells = [goal - 4, goal - 3, goal - 2, goal - 1, goal].map(i => real(board, i));
        const bounce = landing(board, goal - 2, 5, 'bounce');
        const exact = landing(board, goal - 2, 5, 'exact');
        const where = (to) => to - (goal - 4);
        return `<div class="pic pic-stack">
            ${panel(strip(cells, { tokens: [{ seat: 0, at: where(bounce.to) }], goalAt: 4, ghost: 2 }), '余った分は戻る：ゴールの2マス手前で5')}
            ${panel(strip(cells, { tokens: [{ seat: 0, at: where(exact.to) }], goalAt: 4 }), 'ちょうど：同じ5が出ても')}
            ${caption([
                `<b>戻る</b>：ゴールを3マス越える → ゴールから3マス戻って、${goal - bounce.to}マス手前`,
                '<b>ちょうど</b>：越える目なら、その番は動かない',
                'どちらも、ゴールに着いたらすぐに勝ち'
            ])}</div>`;
    },

    // 3つの盤
    boards: () => {
        const row = (id) => {
            const b = BOARDS[id];
            const icons = [...new Set(b.cells.map(c => c.icon))].slice(0, 4).map(i => `<span class="pic-icon">${iconSvg(i)}</span>`).join('');
            return `<div class="pic-lrow"><span class="pic-icons">${icons}</span><span><b>${b.title}</b></span><span class="pic-n">${b.cells.length - 1}マス</span></div>`;
        };
        return `<div class="pic">${panel(`<div class="pic-lower">${['tokaido', 'sweets', 'space'].map(row).join('')}</div>`)}${caption([
            '東海道は長め、お菓子の国は短め',
            '盤によって、効果のマスの並びが違う'
        ])}</div>`;
    }
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
