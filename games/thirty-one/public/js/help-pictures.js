/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：score / swap / swapAll / thirtyone / knock / lives
 * 点・31点か・ライフの増減は、ゲームの判定（handScore・WIN_SCORE・LIVES）から計算する
 */

import { cardHtml, livesHtml } from './art.js';
import { LIVES, WIN_SCORE, TRIPLE_SCORE, handScore } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const row = (cards, { cls = '', marks = {} } = {}) => `<span class="pic-row ${cls}">${cards.map(c => cardHtml(c, { cls: `sm ${marks[c] ?? ''}` })).join('')}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const block = (inner, text = '') => `<div class="pic-card">${inner}${note(text)}</div>`;
const pts = (score, cls = '') => `<span class="pic-pts ${cls}">${score}点</span>`;
const okMark = (text) => `<span class="pic-mark ok">○ ${text}</span>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;

// 手札と点
const hand = (cards, text, marks) => block(`${row(cards, { marks })}${pts(handScore(cards), handScore(cards) >= WIN_SCORE ? 'max' : '')}`, text);

// 1行：名前・手札・点・ライフ
const line = (name, cards, tag, lives, lost = 0) => `<div class="pic-line"><span class="pic-name">${name}</span>${row(cards)}${pts(handScore(cards), handScore(cards) >= WIN_SCORE ? 'max' : '')}${tag}${livesHtml(lives, LIVES, lost)}</div>`;

const SCENES = {
    // 点の数え方：同じマークの合計。違うマークの札は数えない
    score: () => pic(`${hand(['AS', 'KS', 'QS'], '3枚とも同じマーク', {})}${hand(['AS', 'KS', '7H'], '♠だけ数える：11＋10', { '7H': 'pic-ng' })}${hand(['7S', '8H', '9D'], 'マークがばらばら：最大の9', { '7S': 'pic-ng', '8H': 'pic-ng' })}${hand(['7S', '7H', '7D'], `同じ数字の3枚は${TRIPLE_SCORE}点`, {})}${caption([`A は11点、10・J・Q・K は10点`, `3枚とも同じマークの最大は${WIN_SCORE}点`])}`),

    // 交換：手札の1枚と、場の1枚
    swap: () => {
        const before = ['KS', 'QS', '7H'];
        const table = ['AS', '8D', '9C'];
        const after = ['KS', 'QS', 'AS'];
        return pic(`${block(`${row(before, { marks: { '7H': 'pic-up' } })}${pts(handScore(before))}`, '手札')}${block(row(table, { marks: { AS: 'pic-up' } }), '場')}${arrow}${block(`${row(after)}${pts(handScore(after), 'max')}`, '手札')}${block(row(['7H', '8D', '9C']), '場')}${caption(['手札の♥7と、場の♠A を交換', `手札が ${handScore(after)}点 になり、すぐラウンドが終わる`])}`);
    },

    // 全交換：3枚とも
    swapAll: () => {
        const mine = ['7S', '8H', '9D'];
        const table = ['AH', 'KH', '9H'];
        return pic(`${block(`${row(mine)}${pts(handScore(mine))}`, '手札')}${block(row(table), '場')}${arrow}${block(`${row(table)}${pts(handScore(table))}`, '手札')}${block(row(mine), '場')}${caption(['3枚とも交換。手札が悪いときの立て直し', '場に出した3枚は、次の人が使える'])}`);
    },

    // 31点：ほかの全員がライフを失う
    thirtyone: () => pic(`<div class="pic-lines">${line('あなた', ['AD', 'KD', 'TD'], okMark('31点'), LIVES)}${line('CPU1', ['AS', 'KS', '7H'], ngMark('ライフ −1'), LIVES - 1, 1)}${line('CPU2', ['9C', '8C', 'QH'], ngMark('ライフ −1'), LIVES - 1, 1)}</div>${caption(['31点になった瞬間に、ラウンドが終わる', '31点でない人は、全員ライフを1つ失う'])}`),

    // ノック：ほかの人が1回ずつ番を打ち、いちばん低い人が失う
    knock: () => pic(`<div class="pic-lines">${line('あなた（ノック）', ['AH', 'KH', '5C'], '', LIVES)}${line('CPU1', ['QS', 'JS', '8D'], '', LIVES)}${line('CPU2', ['9C', '8H', 'KD'], ngMark('最低'), LIVES - 1, 1)}</div>${caption(['ノックのあと、ほかの人が1回ずつ番を打つ', 'そのあと全員の手札を開いて、いちばん低い人がライフを1つ失う', '同じ点で並べば、みんな失う'])}`),

    // ライフ：0で脱落
    lives: () => pic(`${block(livesHtml(LIVES), '最初')}${arrow}${block(livesHtml(LIVES - 1, LIVES, 1), '1つ失う')}${arrow}${block(livesHtml(0, LIVES, 1), '0で脱落')}${caption(['最後まで残った1人の勝ち'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
