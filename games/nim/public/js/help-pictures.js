/**
 * 遊び方の図：画面と同じ石（art.js の stoneSvg・.stone）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：goal / take / ng / limit / misere / kayles / nimsum / winmove
 * 数・勝ちの手は nim-math.js の関数で計算する
 */

import { stoneSvg, pinSvg } from './art.js';
import { nimSum, winningMoves, applyMove, legalMoves, kaylesApply, segmentsOf } from './nim-math.js';

// 石1つ。kind：'' ふつう、pick（取る石：金色）、gone（取られたあと：うすい輪）、ng（取れない石）、last（最後の1個）
const stone = (seed, kind = '') => `<span class="ps ${kind}">${stoneSvg(seed)}</span>`;

// 1つの山（左はしから n 個。右はしの take 個が取る石）。total：場所を取っておく数
function pile(n, { take = 0, gone = 0, kind = 'pick', seed = 0, label = '' } = {}) {
    const keep = n - take;
    const cells = [
        ...Array.from({ length: keep }, (_, i) => stone(seed + i)),
        ...Array.from({ length: take }, (_, i) => stone(seed + keep + i, kind)),
        ...Array.from({ length: gone }, () => '<i class="ps slot"></i>')
    ];
    return `<span class="pic-pile">${label ? `<small>${label}</small>` : ''}<span class="pic-stones">${cells.join('')}</span></span>`;
}

const panel = (body, note = '') => `<div class="pic-panel">${note ? `<span class="pic-note">${note}</span>` : ''}${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const piles = (list, options = () => ({})) => `<span class="pic-piles">${list.map((n, i) => pile(n, { seed: i * 5, ...options(n, i) })).join('')}</span>`;
const bin = (v, bits) => v.toString(2).padStart(bits, '0');

const SCENES = {
    // 山の並び：最後の1個を取った人の勝ち
    goal: () => `<div class="pic">${panel(piles([3, 4, 5]), '3つの山')}${caption([
        '石を取り合って、<b>最後の1個</b>を取った人の勝ち',
        'ミゼアは、最後の1個を取った人の<b>負け</b>'
    ])}</div>`,

    // 1つの山の右はしから、いくつでも
    take: () => {
        const before = [3, 4, 5];
        const after = applyMove(before, { pile: 2, count: 3 });
        return `<div class="pic pic-stack">${panel(`<div class="pic-seq">${piles(before, (n, i) => (i === 2 ? { take: 3 } : {}))}<span class="pic-arrow">→</span>${piles(after, (n, i) => (i === 2 ? { gone: 3 } : {}))}</div>`, '山3の右はしから3個を取る')}
            ${caption(['石をタップすると、<b>そこから右はしまで</b>が選ばれる（金色）', '指でなぞると、選ぶ数が変わる。「取る」で決める'])}</div>`;
    },

    // 2つの山からは取れない・0個はだめ
    ng: () => `<div class="pic">${panel(`<div class="pic-seq">${piles([3, 4, 5], (n, i) => (i < 2 ? { take: 1, kind: 'ng' } : {}))}</div><span class="pic-mark ng">✕ 2つの山から同時には取れない</span>`, 'できない')}${caption([
        '1回に取れるのは、<b>1つの山だけ</b>',
        '1個も取らずに番を渡すことは、できない'
    ])}</div>`,

    // 上限つき（3個まで）
    limit: () => {
        const limit = 3;
        return `<div class="pic pic-stack">${panel(`<div class="pic-seq">${piles([6], () => ({ take: limit }))}<span class="pic-mark ok">✓ ${limit}個まで</span></div>`, `${limit}個までの山で、右の${limit}個を取る`)}
            ${panel(`<div class="pic-seq">${piles([6], () => ({ take: limit + 1, kind: 'ng' }))}<span class="pic-mark ng">✕ ${limit + 1}個は取れない</span></div>`)}
            ${caption([`「取れる数」を決めると、1回に取れるのはその数まで`])}</div>`;
    },

    // ミゼア：最後を相手に取らせる
    misere: () => {
        const start = [1, 1, 3];
        const [move] = winningMoves(start, { misere: true });
        const after = applyMove(start, move);
        return `<div class="pic">${panel(`<div class="pic-seq">${piles(start, (n, i) => (i === move.pile ? { take: move.count } : {}))}<span class="pic-arrow">→</span>${piles(after)}</div>`, 'ミゼアの終盤')}${caption([
            `山${move.pile + 1}から${move.count}個取って、1個の山を<b>${after.length}つ</b>残す`,
            '相手は1個ずつ取るしかなく、<b>最後の1個を取らされる</b>'
        ])}</div>`;
    },

    // ケイレス：まん中の1本を倒して、左右を同じ長さに分ける
    kayles: () => {
        const start = Array(7).fill(1);
        const move = { pile: 3, count: 1 };
        const after = kaylesApply(start, move);
        const row = (pins, pick = null) => `<span class="pic-pins">${pins.map((up, i) => `<span class="pp${!up ? ' gone' : pick && i >= pick.pile && i < pick.pile + pick.count ? ' pick' : ''}">${pinSvg()}</span>`).join('')}</span>`;
        return `<div class="pic">${panel(`<div class="pic-seq">${row(start, move)}<span class="pic-arrow">→</span>${row(after)}</div>`, 'まん中の1本を倒す')}${caption([
            `ピンが <b>${segmentsOf(after).join('本と')}本</b>の並びに分かれる`,
            'あとは相手の手を反対側でまねると、<b>最後の1本は自分のもの</b>'
        ])}</div>`;
    },

    // ニム和：2進数にして桁ごとに数える
    nimsum: () => {
        const list = [3, 4, 5];
        const sum = nimSum(list);
        const bits = Math.max(...list.map(n => n.toString(2).length));
        return `<div class="pic">${panel(`<div class="pic-xor">${list.map(n => `<div class="xr"><span>${n}</span><b>${bin(n, bits)}</b></div>`).join('')}<div class="xr total"><span>ニム和</span><b>${bin(sum, bits)}</b></div></div>`, '2進数にして、桁ごとに')}${caption([
            '各桁の1が<b>奇数個</b>なら1、偶数個なら0',
            `3・4・5 のニム和は <b>${sum}</b>（0ではない）`,
            'ニム和が0でない局面で自分の番なら、<b>必ず勝てる</b>'
        ])}</div>`;
    },

    // 勝ちの手：取ったあとのニム和を0にする
    winmove: () => {
        const start = [3, 4, 5];
        const move = winningMoves(start)[0];
        const after = applyMove(start, move);
        const bits = Math.max(...start.map(n => n.toString(2).length));
        return `<div class="pic pic-stack">${panel(`<div class="pic-seq">${piles(start, (n, i) => (i === move.pile ? { take: move.count } : {}))}<span class="pic-arrow">→</span>${piles(after)}</div>`, `山${move.pile + 1}から${move.count}個を取る`)}
            ${caption([
                `取ったあと、${after.filter(n => n > 0).join('・')} のニム和は <b>${bin(nimSum(after), bits)}＝0</b>`,
                `ほかの取り方（全${legalMoves(start).length}通り）のうち、ニム和が0になるのは、この1通りだけ`
            ])}</div>`;
    }
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        const scene = SCENES[el.dataset.pic];
        if (scene) el.innerHTML = scene();
    });
}
