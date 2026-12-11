/**
 * 遊び方の図：画面と同じカード（art.js の cardHtml・buildHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：cards / match / sum / multi / face / build / buildcap / trash / score
 * 取れるか・取れる組み合わせ・組の数・点は、ゲームの判定（captureOptions・buildOptions・valueOf・scoreRound）から計算する
 */

import { cardHtml, buildHtml, suitIcon } from './art.js';
import { SUITS, SUIT_NAMES, BIG_CASSINO, LITTLE_CASSINO, valueOf, captureOptions, buildOptions, scoreRound, POINTS } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
// win に入っている札は、金の枠で強調する
const row = (cards, { win = [], cls = '' } = {}) => `<span class="pic-row ${cls}">${cards.map(c => cardHtml(c, { cls: win.includes(c) ? 'pic-win' : '' })).join('')}</span>`;
const group = (cards, text = '', options) => `<div class="pic-card">${row(cards, options)}${note(text)}</div>`;
const buildGroup = (build, text = '', { win = false } = {}) => `<div class="pic-card">${buildHtml(build, { cls: win ? 'pic-win' : '', ownerName: build.owner === 0 ? 'あなた' : '相手' })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const plus = '<span class="pic-arrow" aria-hidden="true">＋</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const sumText = (cards) => cards.map(c => valueOf(c)).join(' ＋ ');

// 出した札 card で、場 table から取れる最初の組み合わせ
const firstCapture = (card, table) => captureOptions(card, table, [])[0] ?? [];

const SCENES = {
    // 札の数：A=1、2〜10、J=11、Q=12、K=13。スートは4つ
    cards: () => {
        const sample = ['AS', '5H', '10D', 'JC', 'QS', 'KH'];
        return pic(`<div class="pic-card"><span class="pic-row">${SUITS.map(s => `<span class="pic-suit">${suitIcon(s)}${note(SUIT_NAMES[s])}</span>`).join('')}</span></div>
            ${sample.map(c => group([c], `＝${valueOf(c)}`)).join('')}
            ${caption(['A は 1、J は 11、Q は 12、K は 13'])}`);
    },

    // 同じ数の札を取る
    match: () => {
        const table = ['5C', '2D', 'KS'];
        const card = '5H';
        const take = firstCapture(card, table);
        return pic(`${group(table, '場', { win: take })}${plus}${group([card], '出す')}${arrow}${group([card, ...take], '取る')}${caption([`${valueOf(card)} と同じ数の札を取る`])}`);
    },

    // 合計で取る
    sum: () => {
        const table = ['2D', '3C', 'KS'];
        const card = '5S';
        const take = firstCapture(card, table);
        return pic(`${group(table, '場', { win: take })}${plus}${group([card], '出す')}${arrow}${group([card, ...take], '取る')}${caption([`${sumText(take)} ＝ ${valueOf(card)}`, '何枚でも取れる'])}`);
    },

    // 一度に、いくつもの組を取る
    multi: () => {
        const table = ['3D', '6C', '2H', '4S', '9D'];
        const card = '6H';
        const take = ['6C', '2H', '4S'];
        return pic(`${group(table, '場', { win: take })}${plus}${group([card], '出す')}${arrow}${group([card, ...take], '取る')}${caption(['6 ＝ 6、6 ＝ 2 ＋ 4', '合計が 6 になる組を、何組でも一度に取れる'])}`);
    },

    // 絵札は、同じランクだけ
    face: () => {
        const table = ['KC', '6D', '7S'];
        const card = 'KH';
        const take = firstCapture(card, table);
        const alt = ['6D', '7S'];
        return pic(`${group(table, '場', { win: take })}${plus}${group([card], '出す')}${arrow}${group([card, ...take], '取る')}
            <div class="pic-card">${row(alt, { cls: 'ng' })}${ngMark(`${sumText(alt)} ＝ ${valueOf(card)} でも取れない`)}</div>
            ${caption(['J・Q・K は、同じランクの札だけ取れる', '合計や組には使えない'])}`);
    },

    // 組む：出した札と場の札を重ねて、手札に残した札の数の組を作る
    build: () => {
        const hand = ['4H', '7S', 'QD'];
        const table = ['3C', 'KD'];
        const card = '4H';
        const option = buildOptions(card, hand, table, [], 0)[0];
        const build = { id: 'b1', cards: [card, ...option.take], value: option.value, owner: 0 };
        return pic(`${group(table, '場', { win: option.take })}${plus}${group([card], '出す')}${arrow}${buildGroup(build, `${option.value} の組`)}
            ${group(['7S'], '手札に残す')}
            ${caption([`${valueOf(card)} ＋ ${sumText(option.take)} ＝ ${option.value}`, `手札に ${option.value} の札があるときだけ、組める`, '組の数は 10 まで'])}`);
    },

    // 組を取る：組の数の札で、組ごと取れる。自分の組には足せるが、相手の組は取るだけ
    buildcap: () => {
        const build = { id: 'b1', cards: ['4H', '3C'], value: 7, owner: 1 };
        const table = ['2D'];
        const card = '7S';
        const options = captureOptions(card, table, [build]);
        return pic(`${buildGroup(build, '相手の組', { win: true })}${group(table, '場')}${plus}${group([card], '出す')}${arrow}${group([card, ...build.cards], '取る')}
            ${caption([`${build.value} の札で、組ごと取れる`, options.length ? '相手の組には、札を足せない' : ''].filter(Boolean))}`);
    },

    // 取らずに置く
    trash: () => {
        const table = ['KC', 'QD'];
        const card = '4S';
        return pic(`${group(table, '場')}${plus}${group([card], '出す')}${arrow}${group([...table, card], '場に置く')}${caption(['取らずに、場に置くこともできる', '置いた札は、相手に取られやすい'])}`);
    },

    // 得点の5つ。例のラウンドを scoreRound で数える
    score: () => {
        const captured = [['10D', '2S', 'AC', '5S', '3S', 'AH', 'KD', 'QD', 'JC', '4S', '2C', '3H', '9S', '8D', '7C', 'AD', 'AS'],
            ['5D', '7H', '6C', '4D', '3D', '7S', '6S', '2H', '5C', '8H']];
        const d = scoreRound(captured);
        const mark = (seat, pts) => (seat === 0 ? `<b class="mine">あなた</b> +${pts}` : seat === 1 ? `相手 +${pts}` : '－');
        return pic(`<div class="pic-stack">
            <div class="pic-line"><span class="pic-item">札の枚数</span>${mark(d.cards.winner, POINTS.cards)}<span class="pic-pts">${d.cards.counts.join(' 対 ')}枚</span></div>
            <div class="pic-line"><span class="pic-item">スペード</span>${mark(d.spades.winner, POINTS.spades)}<span class="pic-pts">${d.spades.counts.join(' 対 ')}枚</span></div>
            <div class="pic-line"><span class="pic-item">大カシノ</span>${mark(d.big, POINTS.big)}<span class="pic-pts">${cardHtml(BIG_CASSINO, { cls: 'pic-mini' })}</span></div>
            <div class="pic-line"><span class="pic-item">小カシノ</span>${mark(d.little, POINTS.little)}<span class="pic-pts">${cardHtml(LITTLE_CASSINO, { cls: 'pic-mini' })}</span></div>
            <div class="pic-line"><span class="pic-item">A</span>${mark(d.aces.counts[0] > 0 ? 0 : null, d.aces.counts[0])}<span class="pic-pts">1枚 1点</span></div>
        </div>${caption(['5つの点を、それぞれ数える', `この例は あなた ${d.points[0]}点・相手 ${d.points[1]}点`, '札の枚数とスペードは、同数だとだれにも入らない'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
