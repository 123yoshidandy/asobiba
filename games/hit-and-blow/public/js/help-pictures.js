/**
 * 遊び方の図：ゲームの画面と同じ部品（駒・ヒットとブローの行）で、小さな場面を描く
 * ヒットとブローの数は、手で書かず、ルールの判定（score）から計算する
 * 使い方：HTML の遊び方の中に <div data-pic="hit"></div> を置き、初期化で renderHelpPictures(root) を1回呼ぶ
 */

import { configOf, score } from './game.js';
import { feedbackHtml, guessRowHtml, holeHtml, pegHtml } from './view-parts.js';

const row = (code, secret) => guessRowHtml({ code, ...score(secret, code) });
const pegs = (code) => `<span class="hpegs">${code.map(color => pegHtml(color)).join('')}</span>`;
// ラベル付きの予想の行（答えの行と見比べる図で使う）
const line = (code, secret) => `<div class="pic-line"><span class="pic-note">予想</span>${pegs(code)}${feedbackHtml(score(secret, code).hit, score(secret, code).blow)}</div>`;
const secretRow = (length) => `<div class="hrow"><span class="hpegs">${Array.from({ length }, () => holeHtml('?')).join('')}</span></div>`;
const caption = (text) => `<p class="pic-cap">${text}</p>`;

// 例の答えと予想（赤0 青1 緑2 黄3 紫4）
const SECRET = [0, 1, 2, 3];

const SCENES = {
    // 目的：伏せた並びと、予想の行
    goal: () => `<div class="pic"><div class="pic-panel">${secretRow(4)}${row([0, 2, 4, 1], SECRET)}${row([0, 1, 3, 2], SECRET)}${row(SECRET, SECRET)}</div>` +
        caption('伏せた並びを、ヒントから推理します。ヒントが「ヒット4」になれば正解です') + '</div>',

    // ヒット：色も位置も合う
    hit: () => `<div class="pic"><div class="pic-panel"><div class="pic-line"><span class="pic-note">答え</span>${pegs(SECRET)}</div>${line([0, 4, 4, 3], SECRET)}</div>` +
        caption(`赤と黄は色も位置も合っているので、ヒット${score(SECRET, [0, 4, 4, 3]).hit}`) + '</div>',

    // ブロー：色は合うが位置が違う
    blow: () => `<div class="pic"><div class="pic-panel"><div class="pic-line"><span class="pic-note">答え</span>${pegs(SECRET)}</div>${line([4, 0, 3, 4], SECRET)}</div>` +
        caption(`赤と黄は並びの中にありますが位置が違うので、ブロー${score(SECRET, [4, 0, 3, 4]).blow}`) + '</div>',

    // 同じ色が重なるとき：数えるのは、答えにある数まで
    repeat: () => {
        const secret = [0, 0, 1, 2];
        const guess = [0, 1, 1, 1];
        const s = score(secret, guess);
        return `<div class="pic"><div class="pic-panel"><div class="pic-line"><span class="pic-note">答え</span>${pegs(secret)}</div>${line(guess, secret)}</div>` +
            caption(`青は答えに1つだけなので、ヒット${s.hit}・ブロー${s.blow}。同じ駒を2回数えることはありません`) + '</div>';
    },

    // 入力：色を選んで枠に入れ、決定する
    input: () => `<div class="pic pic-stack"><div class="pic-panel"><div class="pic-line"><span class="pic-note">入力</span><span class="hpegs">${pegHtml(0)}${pegHtml(2)}${holeHtml()}${holeHtml()}</span></div>` +
        `<div class="pic-line"><span class="pic-note">色</span><span class="hpegs">${[0, 1, 2, 3, 4].map(c => pegHtml(c)).join('')}</span></div></div>` +
        caption('下の色を押すと、左から順に枠へ入ります。枠を押すとその色を外せます。そろったら「決定」') + '</div>',

    // メモ：使わない色に ✕、使う色に ○
    memo: () => `<div class="pic pic-stack"><div class="pic-panel"><div class="pic-line pic-memo"><span class="pic-note">メモ</span>` +
        `<span class="hpegs"><span class="memo-cell memo-no">${pegHtml(0)}</span><span class="memo-cell memo-yes">${pegHtml(1)}</span><span class="memo-cell">${pegHtml(2)}</span></span></div></div>` +
        caption('メモを入れると、色を押すたびに「✕（使わない）」「○（使う）」「なし」と変わります。推理の手がかりに使えます') + '</div>',

    // 2人対戦：出題と回答を交代する
    duel: () => `<div class="pic pic-stack"><div class="pic-panel pic-flow">` +
        `<div class="pic-line"><span class="pic-tag">1回戦</span>A が出題 <span class="pic-arrow">→</span> B が回答</div>` +
        `<div class="pic-line"><span class="pic-tag">2回戦</span>B が出題 <span class="pic-arrow">→</span> A が回答</div></div>` +
        caption('当てるまでの回数が少ない人の勝ちです。当てられなかったときは「回数＋1」として数えます') + '</div>',

    // 難しさ：色の数と桁数
    levels: () => {
        const rows = ['easy', 'normal', 'hard'].map(level => {
            const c = configOf(level);
            return `<div class="pic-line pic-level"><span class="pic-tag">${c.label}</span><span class="pic-note">${c.colors}色・${c.length}個・${c.repeat ? '同じ色あり' : '同じ色なし'}・${c.tries}回</span></div>`;
        }).join('');
        return `<div class="pic pic-stack"><div class="pic-panel">${rows}</div></div>`;
    }
};

export const sceneNames = () => Object.keys(SCENES);
export const scene = (name) => SCENES[name]();

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        const make = SCENES[el.dataset.pic];
        if (make) el.innerHTML = make();
    });
}
