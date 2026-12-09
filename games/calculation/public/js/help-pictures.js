/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 置ける・置けないは、ルールの関数（game.js の needRank など）で決める
 *   場面：goal / steps / wrap / layout / place / up
 */

import { cardHtml, backHtml, RANK_LABELS } from './art.js';
import { cardOf, needRank, sequenceRank, baseCard, KING, RANKS, FOUNDATIONS } from './game.js';

const S = 0, H = 1, D = 2, C = 3;
const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const withNote = (body, text) => `<div class="pic-card">${body}${note(text)}</div>`;
const arrow = (text = '→') => `<span class="pic-arrow" aria-hidden="true">${text}</span>`;
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const pile = (cards) => `<div class="pic-pile">${cards.join('')}</div>`;
const line = (label, body) => `<div class="pic-line">${note(label)}${body}</div>`;

// 組札 i の、n 枚目（0 始まり）の札（スートは組札ごとに決めた絵用のもの）
const sequenceCard = (i, n) => cardOf(i, sequenceRank(i, n));

// 組札 i に、最初の土台だけを置いたときの、次の札
const NEXT_AFTER_BASE = Array.from({ length: FOUNDATIONS }, (_, i) => needRank(i, 1));

const SCENES = {
    // 目的：土台の4枚から、K まで
    goal: () => {
        const bases = Array.from({ length: FOUNDATIONS }, (_, i) => cardHtml(baseCard(i)));
        const kings = Array.from({ length: FOUNDATIONS }, (_, i) => cardHtml(cardOf(i, KING), { cls: 'pic-on' }));
        return pic(`${withNote(`<span class="pic-row">${bases.join('')}</span>`, '最初の組札')}${arrow('…')}${withNote(`<span class="pic-row">${kings.join('')}</span>`, '4つとも K まで')}${caption([`山札の${RANKS * FOUNDATIONS - FOUNDATIONS}枚を1枚ずつめくって積む`, `${RANKS * FOUNDATIONS}枚すべて積めれば上がり`])}`);
    },

    // 増やし方：1ずつ・2ずつ・3ずつ・4ずつ
    steps: () => {
        const rows = Array.from({ length: FOUNDATIONS }, (_, i) => line(`${i + 1}ずつ`, `${[0, 1, 2, 3].map(n => cardHtml(sequenceCard(i, n))).join('')}${arrow('…')}`));
        return pic(`${rows.join('')}`);
    },

    // 13 を超えたら 13 を引く：2ずつなら、Q の次は A
    wrap: () => {
        const cards = [4, 5, 6, 7].map(n => cardHtml(sequenceCard(1, n), { cls: n === 6 ? 'pic-on' : '' }));
        return pic(`${line('2ずつ', cards.join(''))}${caption(['Q（12）に 2 を足すと 14', '13 を引いて <b>A（1）</b>になる'])}`);
    },

    // 盤の見方：上の段が山札・今の札・組札、下の段が控え
    layout: () => {
        const bases = Array.from({ length: FOUNDATIONS }, (_, i) => cardHtml(baseCard(i)));
        const piles = [[cardOf(D, 8)], [cardOf(C, 11), cardOf(H, 5)], [], [cardOf(S, 9)]].map(cards => (cards.length ? pile(cards.map(card => cardHtml(card))) : '<span class="pic-slot">空き</span>'));
        return pic(`${withNote(backHtml(), '山札')}${withNote(cardHtml(cardOf(H, 6)), '今の札')}${withNote(`<span class="pic-row">${bases.join('')}</span>`, '組札')}<div class="pic-line">${note('控え')}${piles.join('')}</div>${caption(['上の段に、山札・今の札・組札4つ', '下の段が、控え4つ'])}`);
    },

    // 控えに置く：先に使う札を上に重ねる
    place: () => {
        // 1つ目の組札は、次に 3 を待つ。9 はずっと先
        const good = pile([cardHtml(cardOf(D, 8)), cardHtml(cardOf(S, 2), { cls: 'pic-on' })]);
        const bad = pile([cardHtml(cardOf(S, 2)), cardHtml(cardOf(D, 8), { cls: 'pic-ng' })]);
        return pic(`<div class="pic-card">${good}${mark(true, '3 が上')}</div><div class="pic-card">${bad}${mark(false, '9 が上')}</div>${caption(['先に使う札を、<b>上</b>に重ねる', '9 を上にすると、下の 3 が使えなくなる'])}`);
    },

    // 組札に積める札：次に要る数字なら積める
    up: () => {
        const tries = [[cardOf(C, 1), 0], [cardOf(H, 3), 1], [cardOf(D, 8), 0]].map(([card, target]) => {
            const ok = needRank(target, 1) === card % RANKS;
            return `<div class="pic-card">${cardHtml(card, { cls: ok ? 'pic-on' : 'pic-ng' })}${mark(ok, ok ? `${target + 1}ずつの組札へ` : '積めない')}</div>`;
        });
        const waits = NEXT_AFTER_BASE.map(rank => RANK_LABELS[rank]).join('・');
        return pic(`${tries.join('')}${caption([`最初は、次に ${waits} を待っている`, '控えの一番上の札も、同じように積める'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
