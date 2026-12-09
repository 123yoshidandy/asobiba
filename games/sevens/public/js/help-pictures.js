/**
 * 遊び方の図：画面と同じトランプと場の段（art.js の cardHtml・slotHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 出せる場所・出せない札は、ゲームの判定（openSlots・legalMoves）から出す
 *   場面：start / play / ng / pass / out / rank / tunnel / joker
 */

import { cardHtml, slotHtml } from './art.js';
import { JOKER, MAX_PASSES, FIRST_CARD, SUITS, cardOf, openSlots, legalMoves } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const item = (body, text = '') => `<div class="pic-card">${body}${note(text)}</div>`;
const sevens = SUITS.map(s => '7' + s);

// 場の1段のうち、from〜to の数字だけを描く。table：場の札、rules：設定。出せる場所は判定から光らせる
function strip(suit, from, to, table, rules = {}, fresh = []) {
    const placed = new Set(table);
    const open = openSlots(table, rules);
    const cells = [];
    for (let rank = from; rank <= to; rank++) {
        const card = cardOf(rank, suit);
        cells.push(placed.has(card)
            ? cardHtml(card, { cls: fresh.includes(card) ? 'fresh' : '' })
            : slotHtml(card, { cls: open.includes(card) ? 'open mine' : '' }));
    }
    return `<div class="board-row">${cells.join('')}</div>`;
}

// パスの残り（画面の席と同じ丸）
const passes = (left) => `<span class="passes">${Array.from({ length: MAX_PASSES }, (_, i) => `<i class="${i < left ? 'on' : ''}"></i>`).join('')}</span>`;

const SCENES = {
    // はじめ：7を場に並べ、ダイヤの7を持っていた人から
    start: () => pic(`${item(`<span class="pic-row">${sevens.map(c => cardHtml(c, { cls: c === FIRST_CARD ? 'pic-win' : '' })).join('')}</span>`, '7は初めから場に')}${caption(['<b>ダイヤの7</b>を持っていた人から始める'])}`),

    // 出す：場の札の隣が出せる
    play: () => {
        const table = [...sevens];
        const open = openSlots(table).filter(c => c[1] === 'S').length;
        return pic(`${item(strip('S', 4, 10, table), '光っている場所に出せる')}${caption([`7の隣の <b>6</b> と <b>8</b>（${open}か所）から、外へ順に`])}`);
    },

    // 出せない：間が空いている
    ng: () => {
        const table = [...sevens, '8H'];
        const card = '4H';
        const ok = legalMoves([card], table).cards.includes(card);
        return pic(`${item(strip('H', 3, 9, table))}${item(cardHtml(card, { cls: ok ? '' : 'pic-ng' }), '')}${caption([...(ok ? [] : ['<span class="pic-mark ng">✕ 出せない</span>']), '5 と 6 がまだ出ていないので、4 は出せない'])}`);
    },

    // パス：3回まで
    pass: () => pic(`${Array.from({ length: MAX_PASSES + 1 }, (_, i) => item(passes(MAX_PASSES - i), i === 0 ? 'はじめ' : `${i}回目`)).join(arrow)}${caption([`パスは<b>${MAX_PASSES}回</b>まで。席の丸が残りの回数`])}`),

    // 脱落：手札をすべて場に並べる。離れた札は、列がつながるまでその先に出せない
    out: () => {
        const dropped = ['2C', '3C', 'JC'];
        const table = [...sevens, '8C', ...dropped];
        const open = openSlots(table).filter(c => c[1] === 'C').map(c => (c[0] === 'T' ? '10' : c[0]));
        return pic(`${item(strip('C', 1, 13, table, {}, dropped), '枠の札が、脱落した人の札')}${caption(['<span class="pic-mark ng">脱落</span> 手札は離れていても場に置く', `出せるのは、7からつながった列の隣（${open.join(' と ')}）だけ`])}`);
    },

    // 順位：上がった順。脱落は下から
    rank: () => pic(`<div class="pic-stack">${[['1位', '最初に上がった人'], ['2位', '次に上がった人'], ['3位', 'あとで脱落した人'], ['4位', '先に脱落した人']].map(([rank, text], i) => `<div class="pic-line"><b class="pic-rank ${i === 0 ? 'best' : ''}">${rank}</b>${text}</div>`).join('')}</div>${caption(['上がった人が上、脱落した人が下', '残りが1人になったら終わり（その人は残った順位）'])}`),

    // トンネル：A まで並んだら K から続けられる
    tunnel: () => {
        const table = [...sevens, ...[1, 2, 3, 4, 5, 6].map(r => cardOf(r, 'S'))];
        const rules = { tunnel: true };
        const wrapped = openSlots(table, rules).includes('KS');
        return pic(`${item(strip('S', 1, 13, table, rules), 'A まで並んだ')}${caption([...(wrapped ? ['A の次に <b>K</b> を出せる（K・Q・J…と続く）'] : []), '8 から上へも、今までどおり出せる'])}`);
    },

    // ジョーカー：出せる場所の札の代わりに出す。持っている人がその札を出して引き取る
    joker: () => {
        const table = [...sevens, '6D', '8D'];
        const slot = legalMoves([JOKER, 'KD'], table).joker.find(c => c === '5D');
        return pic(`${item(cardHtml(JOKER), '代わりに出す')}${arrow}${item(strip('D', 4, 9, table), `${slot ? '5' : ''} の場所へ`)}${arrow}${item(`<span class="pic-row">${cardHtml('5D')}${cardHtml(JOKER, { cls: 'pic-ng' })}</span>`, '5 を出して引き取る')}${caption(['ダイヤの5を持っていた人が、すぐに5を出す', 'ジョーカーは、その人の手札に入る'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
