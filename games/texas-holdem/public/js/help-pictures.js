/**
 * 遊び方の図：画面と同じトランプ・チップ（art.js）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / flow / blinds / actions / ranks / showdown / sidepot / end
 * 役の並びと、ショーダウンの5枚は、ゲームの判定（evaluate・bestFive）で決める
 */

import { cardHtml, slotHtml, chipHtml, chipTone, dealerButton, blindTag } from './art.js';
import { evaluate, bestFive, categoryName } from './hand.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body, cls = '') => `<div class="pic ${cls}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const row = (cards, text = '', cls = '') => `<div class="pic-card"><span class="pic-row ${cls}">${cards.join('')}</span>${note(text)}</div>`;
const faces = (cards, { tiny = false, use = null } = {}) => cards.map(c => cardHtml(c, { cls: `${tiny ? 'tiny' : ''} ${use ? (use.has(c) ? 'pic-pick' : 'pic-ng') : ''}` }));
const chips = (amount) => `${chipHtml({ tone: chipTone(amount) })}${amount}`;

// 役の並び（強い順）
const RANKS = [
    ['AS KS QS JS TS', 'ロイヤルフラッシュ', 'A から 10 までの同じスート'],
    ['9H 8H 7H 6H 5H', 'ストレートフラッシュ', '同じスートで、数字が5つ続く'],
    ['7S 7H 7D 7C KD', 'フォーカード', '同じ数字が4枚'],
    ['KS KH KD 2S 2H', 'フルハウス', '同じ数字が3枚と、2枚'],
    ['AD JD 8D 6D 2D', 'フラッシュ', '同じスートが5枚'],
    ['9S 8D 7C 6H 5D', 'ストレート', '数字が5つ続く（A は 1 としても使える）'],
    ['9S 9H 9D KC 2S', 'スリーカード', '同じ数字が3枚'],
    ['JS JH 4D 4C AH', 'ツーペア', '同じ数字の組が2つ'],
    ['JS JH 9D 4C 2H', 'ワンペア', '同じ数字が2枚'],
    ['AS KD 9C 4H 2S', 'ハイカード', 'どれにも当てはまらない（高い札で比べる）']
];

const SCENES = {
    // 目的：手札2枚と場の5枚で、いちばん強い役を作り、ポットを取る
    goal: () => pic(`${row(faces(['AS', 'AH']), '手札（自分だけ）')}<span class="pic-arrow" aria-hidden="true">＋</span>${row(faces(['AD', '9C', '9S', '4H', '2D'], { tiny: true }), '場の5枚（全員の）')}${arrow}<div class="pic-card"><span class="pic-score best">${categoryName(evaluate(['AS', 'AH', 'AD', '9C', '9S']))}</span>${note('いちばん強い5枚')}</div>${caption(['7枚から、<b>強い5枚</b>で役を作る', '勝った人が、ポットをもらう'])}`),

    // 1ハンドの流れ：4回の賭けと、開いていく場のカード
    flow: () => {
        const board = ['KH', '7D', '2C', 'JS', '7S'];
        const line = (label, sub, open) => `<div class="pic-line"><span class="pic-name">${label}<small>${sub}</small></span><span class="pic-row">${Array.from({ length: 5 }, (_, i) => (i < open ? cardHtml(board[i], { cls: 'tiny' }) : slotHtml('tiny'))).join('')}</span></div>`;
        return pic(`${line('① プリフロップ', '手札だけで賭ける', 0)}${line('② フロップ', '場に3枚', 3)}${line('③ ターン', '1枚足す', 4)}${line('④ リバー', 'もう1枚、最後の賭け', 5)}`, 'pic-stack');
    },

    // ブラインドとボタン：ボタンの左から、強制の賭け金
    blinds: () => pic(`<div class="pic-card"><span class="pic-row">${dealerButton()}</span>${note('ボタン')}${note('ハンドごとに左へ')}</div>${arrow}<div class="pic-card">${blindTag('SB')}${chips(10)}${note('スモール')}</div><div class="pic-card">${blindTag('BB')}${chips(20)}${note('ビッグ')}</div>${caption(['ボタンの<b>左</b>の人から順に、強制で出す', '最初は 10 と 20。5ハンドごとに上がる'])}`),

    // 賭け方：4つの動き
    actions: () => pic(`<div class="pic-card"><span class="pic-btn fold">フォールド</span>${note('降りる')}</div><div class="pic-card"><span class="pic-btn call">チェック</span>${note('払わずに次へ')}</div><div class="pic-card"><span class="pic-btn call">コール 40</span>${note('今の額に合わせる')}</div><div class="pic-card"><span class="pic-btn raise">レイズ 120</span>${note('額を上げる')}</div>${caption(['今の額が 40 のとき、<b>レイズ</b>は 80 以上から', '持っているチップを全部出すのが<b>オールイン</b>'])}`),

    // 役の強さ（強い順）
    ranks: () => pic(RANKS.map(([text, name, hint], i) => {
        const cards = text.split(' ');
        return `<div class="pic-line"><span class="pic-rank">${i + 1}</span><span class="pic-row">${faces(cards, { tiny: true }).join('')}</span><span class="pic-name">${name}<small>${hint}</small></span></div>`;
    }).join(''), 'pic-stack'),

    // ショーダウン：7枚から、いちばん強い5枚
    showdown: () => {
        const hole = ['AS', 'AH'];
        const board = ['AD', '9C', '9S', '4H', '2D'];
        const best = bestFive([...hole, ...board]);
        const use = new Set(best);
        return pic(`${row(faces(hole, { tiny: true, use }), '手札')}${row(faces(board, { tiny: true, use }), '場の5枚')}${arrow}<div class="pic-card"><span class="pic-score best">${categoryName(evaluate(best))}</span>${note('使うのは光った5枚')}</div>${caption(['手札と場の<b>どの5枚</b>を使ってもよい', '手札を1枚も使わなくてもよい'])}`);
    },

    // サイドポット：オールインの額までを争う
    sidepot: () => {
        const bar = (name, segs) => `<div class="pic-card"><span class="pic-bar">${segs.map(([cls, h, text]) => `<span class="seg ${cls}" style="height:${h}px">${text}</span>`).join('')}</span>${note(name)}</div>`;
        return pic(`${bar('A（100）', [['a', 14, '']])}${bar('B（300）', [['a', 14, ''], ['b', 28, '']])}${bar('C（500）', [['a', 14, ''], ['b', 28, ''], ['back', 28, '戻る']])}${caption(['青：<b>メインポット 300</b>（A・B・C）', '緑：<b>サイドポット 400</b>（B・C だけ）', 'C が余分に賭けた 200 は、C に戻る'])}`);
    },

    // 終わり：チップがいちばん多い人の勝ち
    end: () => {
        const list = [['あなた', 1840, true], ['CPU1', 1230, false], ['CPU2', 930, false], ['CPU3', 0, false]];
        return pic(list.map(([name, amount, win], i) => `<div class="pic-line"><span class="pic-rank">${i + 1}</span><span class="pic-name">${name}</span>${amount > 0 ? `<span class="pic-score ${win ? 'best' : ''}">${chips(amount)}</span>` : '<span class="pic-mark ng">✕ 脱落</span>'}</div>`).join('')
            + caption(['決めたハンド数が終わるか、1人以外のチップがなくなったら終わり', '<b>チップがいちばん多い人</b>の勝ち']), 'pic-stack');
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
