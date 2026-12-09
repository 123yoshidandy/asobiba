/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：end / bid / follow / trick / broken / score / bags / nil
 */

import { cardHtml } from './art.js';
import { DEFAULT_TARGET, BAG_LIMIT, BAG_PENALTY, NIL_BONUS, trickWinner, scoreRound } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '') => `<div class="pic-card">${cardHtml(c, { cls })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ngNote = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const ngCard = (c, text) => `<div class="pic-card">${cardHtml(c, { cls: 'pic-ng' })}${ngNote(text)}</div>`;
const chip = (text, label, cls = '') => `<div class="pic-card"><span class="pic-score ${cls}">${text}</span>${note(label)}</div>`;
const signed = (n) => (n > 0 ? `+${n}` : String(n));

const SCENES = {
    // 終わり：目標の点に先に着いた組の勝ち
    end: () => pic(`${chip(DEFAULT_TARGET, 'あなたの組', 'best')}${chip(380, '相手の組')}${caption([`先に<b>${DEFAULT_TARGET}点</b>に着いた組の勝ち`, '250点で終わる設定もある'])}`),

    // ビッド：2人のビッドの合計が組の目標。ニルは数えない
    bid: () => pic(`${chip(3, 'あなた', 'best')}${chip(2, '左')}${chip(4, '向かい', 'best')}${chip('ニル', '右')}${caption(['あなたの組の目標は 3＋4 ＝ <b>7</b>', 'ニル（0）は目標に数えない'])}`),

    // 出す：最初のスートを持っていれば、それを出す
    follow: () => pic(`${card('7C', '最初のスート')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('3C')}${cardHtml('9C')}${cardHtml('KH', { cls: 'pic-ng' })}</span><span class="pic-mark ng">✕ ハートは出せない</span></div>${caption(['クラブがあるなら、クラブを出す', 'なければ何を出してもよい'])}`),

    // トリック：スペードが出ていれば、一番高いスペードが取る
    trick: () => {
        const trick = [{ seat: 0, card: '7C' }, { seat: 1, card: 'KC' }, { seat: 2, card: '2S' }, { seat: 3, card: 'AD' }];
        const win = trickWinner(trick);
        return pic(`${trick.map((t, i) => card(t.card, `${i + 1}番目${t.seat === win ? ' 取る' : ''}`, t.seat === win ? 'pic-win' : '')).join('')}${caption(['クラブで始まっても、スペードが出れば<b>スペード</b>が取る', 'スペードが1枚もなければ、最初のスートで一番高い札'])}`);
    },

    // スペードで始める：一度出されたあとから
    broken: () => pic(`${ngCard('QS', 'スペードで始める')}${caption(['スペードが一度出されるまでは、スペードで始められない', 'スペードしか持っていなければ始められる'])}`),

    // 点数：目標以上なら目標×10点＋バッグ、足りなければ目標×10点を引く
    score: () => {
        // 目標は 3＋2 ＝ 5（相方もビッドしているので、ニルは混ざらない）
        const made = scoreRound([3, 0, 2, 0], [4, 0, 3, 0])[0];
        const fail = scoreRound([3, 0, 2, 0], [2, 0, 1, 0])[0];
        return pic(`${chip(signed(made.points), '目標5で7つ取る', 'best')}${chip(signed(fail.points), '目標5で3つ')}${caption(['目標以上：目標×10点 ＋ 超えた1つにつき1点（バッグ）', '足りない：目標×10点を引かれる'])}`);
    },

    // バッグ：10たまると −100点
    bags: () => pic(`${chip(BAG_LIMIT - 1, 'バッグ')}<span class="pic-arrow" aria-hidden="true">＋1</span>${chip(BAG_LIMIT, 'たまった')}${arrow}${chip(signed(-BAG_PENALTY), '点数', 'bad')}${caption([`バッグが<b>${BAG_LIMIT}</b>たまるごとに ${signed(-BAG_PENALTY)}点`, '取りすぎも損になる'])}`),

    // ニル：1つも取らなければ成功
    nil: () => pic(`${chip('ニル', '1つも取らない', 'best')}${arrow}${chip(signed(NIL_BONUS), '成功', 'best')}${chip(signed(-NIL_BONUS), '1つでも取る', 'bad')}${caption([`成功 ${signed(NIL_BONUS)}点・失敗 ${signed(-NIL_BONUS)}点`, '組の目標とは別に数える'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
