/**
 * 遊び方の図：画面と同じカード（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：cards / match / sum / must / trash / scopa / score / prime
 * 取れるか・取れる組み合わせ・値・点は、ゲームの判定（capturesFor・valueOf・primeOf・scoreRound）から計算する
 */

import { cardHtml, suitIcon } from './art.js';
import { SUITS, SUIT_NAMES, SETTEBELLO, valueOf, primeOf, capturesFor, scoreRound } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
// win に入っている札は、金の枠で強調する
const row = (cards, { win = [], cls = '' } = {}) => `<span class="pic-row ${cls}">${cards.map(c => cardHtml(c, { cls: win.includes(c) ? 'pic-win' : '' })).join('')}</span>`;
const group = (cards, text = '', options) => `<div class="pic-card">${row(cards, options)}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const plus = '<span class="pic-arrow" aria-hidden="true">＋</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const okMark = (text) => `<span class="pic-mark ok">○ ${text}</span>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const sumText = (cards) => cards.map(c => valueOf(c)).join(' ＋ ');

// 出した札 card で、場 table から取れる最初の組み合わせ
const firstCapture = (card, table) => capturesFor(card, table)[0] ?? [];

const SCENES = {
    // 札の数：A=1、2〜7、J=8、Q=9、K=10。スートは4つ
    cards: () => {
        const sample = ['AC', '5S', '7B', 'JD', 'QC', 'KS'];
        return pic(`<div class="pic-card"><span class="pic-row">${SUITS.map(s => `<span class="pic-suit">${suitIcon(s)}${note(SUIT_NAMES[s])}</span>`).join('')}</span></div>
            ${sample.map(c => group([c], `＝${valueOf(c)}`)).join('')}
            ${caption(['A は 1、J は 8、Q は 9、K は 10'])}`);
    },

    // 同じ数の札を取る
    match: () => {
        const table = ['5C', '2D', 'KS'];
        const card = '5S';
        const take = firstCapture(card, table);
        return pic(`${group(table, '場', { win: take })}${plus}${group([card], '出す')}${arrow}${group([card, ...take], '取る')}${caption([`${valueOf(card)} と同じ数の札を取る`])}`);
    },

    // 合計で取る
    sum: () => {
        const table = ['2D', '3C', 'KS'];
        const card = '5B';
        const take = firstCapture(card, table);
        return pic(`${group(table, '場', { win: take })}${plus}${group([card], '出す')}${arrow}${group([card, ...take], '取る')}${caption([`${sumText(take)} ＝ ${valueOf(card)}`, '何枚でも取れる'])}`);
    },

    // 同じ数があるときは、合計では取れない
    must: () => {
        const table = ['3C', 'AD', '2S'];
        const card = '3B';
        const options = capturesFor(card, table);
        const alt = ['AD', '2S'];
        const altSum = alt.reduce((s, c) => s + valueOf(c), 0) === valueOf(card);
        return pic(`${group(table, '場')}${plus}${group([card], '出す')}${arrow}${group(options[0], '取る', { win: options[0] })}
            <div class="pic-card">${row(alt, { cls: 'ng' })}${altSum ? ngMark(`${sumText(alt)} ＝ ${valueOf(card)} でも取れない`) : ''}</div>
            ${caption([`${valueOf(card)} と同じ数の札（${options.length}枚）があるので、その札を取る`])}`);
    },

    // 取れる札がなければ、場に置く
    trash: () => {
        const table = ['KC', 'QD'];
        const card = '4S';
        const none = capturesFor(card, table).length === 0;
        return pic(`${group(table, '場')}${plus}${group([card], '出す')}${arrow}${group([...table, card], '場に置く')}${caption([none ? `${valueOf(card)} になる札がない` : '', '取れる札があるときは、置けない'].filter(Boolean))}`);
    },

    // スコパ：場の札を全部取る
    scopa: () => {
        const table = ['4C'];
        const card = '4D';
        const take = firstCapture(card, table);
        const sweep = take.length === table.length;
        return pic(`${group(table, '場', { win: take })}${plus}${group([card], '出す')}${arrow}<div class="pic-card"><span class="flag scopa">スコパ ★</span>${note('場が空になる')}</div>
            ${caption([sweep ? '場の札を全部取ると 1点' : '', '最後の1手は、数えない'].filter(Boolean))}`);
    },

    // 得点の5つ。例のラウンドを scoreRound で数える
    score: () => {
        const captured = [['7D', '6D', 'AC', '5S', '3B', '2D', 'KS', 'QB', 'JC', '4S', '2C', '3S'], ['5D', '7C', '6B', 'AD', '4D', '3D', '7S', '6S', '2B', '5C']];
        const d = scoreRound(captured, [1, 0]);
        const mark = (seat) => (seat === 0 ? '<b class="mine">あなた</b>' : seat === 1 ? '相手' : '－');
        return pic(`<div class="pic-stack">
            <div class="pic-line"><span class="pic-item">カード</span>${mark(d.cards.winner)}<span class="pic-pts">${d.cards.counts.join(' 対 ')}枚</span></div>
            <div class="pic-line"><span class="pic-item">コイン</span>${mark(d.coins.winner)}<span class="pic-pts">${d.coins.counts.join(' 対 ')}枚</span></div>
            <div class="pic-line"><span class="pic-item">セッテベッロ</span>${mark(d.settebello)}<span class="pic-pts">${cardHtml(SETTEBELLO, { cls: 'pic-mini' })}</span></div>
            <div class="pic-line"><span class="pic-item">プリミエラ</span>${mark(d.prime.winner)}<span class="pic-pts">${d.prime.totals.join(' 対 ')}</span></div>
            <div class="pic-line"><span class="pic-item">スコパ</span>${mark(d.scopes[0] > 0 ? 0 : null)}<span class="pic-pts">1回 1点</span></div>
        </div>${caption(['5つの点を、それぞれ数える', `この例は あなた ${d.points[0]}点・相手 ${d.points[1]}点`, 'カード＝取った枚数、コイン＝コインの枚数、セッテベッロ＝コインの7'])}`);
    },

    // プリミエラ：札ごとの値と、4スートの合計の例
    scopone: () => `<div class="pic"><div class="pic-cap"><div><b>あなたの組</b>：あなた ＋ 向かいの人</div><div><b>相手の組</b>：左右の2人</div><div>取った札を、組で合わせて数える</div></div></div>`,
    prime: () => {
        const values = ['7D', '6C', 'AS', '5B', '4D', '3C', '2S', 'KB'];
        const best = ['7D', '6C', 'AS', '5B'];
        const total = best.reduce((s, c) => s + primeOf(c), 0);
        return pic(`${values.map(c => group([c], `${primeOf(c)}`)).join('')}
            ${caption(['札の値（7 が一番大きい）。J・Q・K は 10'])}
            <div class="pic-card">${row(best)}${note(`${best.map(primeOf).join(' ＋ ')} ＝ ${total}`)}</div>
            ${caption(['各スートの一番よい札を1枚ずつ選んで足す'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
