/**
 * 遊び方の図：画面と同じ札（cardHtml）と場の小さな札（miniHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 点は scoring.js の関数で計算する（数字を図の中に書き写さない）
 *   場面：flow / sets / dumpling / maki / pudding / wasabi / chopsticks
 */

import { cardHtml, miniHtml } from './art.js';
import { CARDS } from './cards.js';
import { cardScores, makiIcons, makiScores, puddingScores } from './scoring.js';

const card = (type, extra = '') => cardHtml(type, { cls: `small ${extra}` });
const mini = (type, nigiri) => miniHtml(nigiri ? { type, nigiri } : { type });
const minis = (types) => `<span class="pic-minis">${types.map(t => mini(t)).join('')}</span>`;
const entries = (n, type) => Array.from({ length: n }, () => ({ type }));
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const note = (text) => `<span class="pic-note">${text}</span>`;
const unit = (body, text) => `<div class="pic-unit">${body}${text ? note(text) : ''}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const pts = (n) => `<b class="pic-pt${n < 0 ? ' minus' : ''}">${n < 0 ? '−' : ''}${Math.abs(n)}点</b>`;
const line = (body) => `<div class="pic-line">${body}</div>`;
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const stack = (lines) => `<div class="pic-stack">${lines.join('')}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(l => `<div>${l}</div>`).join('')}</div>`;
const name = (n) => CARDS[n].name;

const SCENES = {
    // 番の流れ：手札から1枚選んで置き、残りは次の人へ
    flow: () => row(`${unit(`<div class="pic-cards">${card('tempura')}${card('salmon', 'pic-pick')}${card('wasabi')}</div>`, '手札から1枚選ぶ')}${arrow}${unit(card('salmon'), '表にして置く')}${caption(['残りの手札は次の人へ渡す'])}`),

    // 天ぷら・刺身：組になった分だけ点
    sets: () => {
        const tempura = cardScores(entries(2, 'tempura')).tempura;
        const sashimi = cardScores(entries(3, 'sashimi')).sashimi;
        const lone = cardScores(entries(2, 'sashimi')).sashimi;
        return row(stack([
            line(`${minis(['tempura', 'tempura'])}<span class="pic-txt">${name('tempura')}2枚</span>${pts(tempura)}`),
            line(`${minis(['sashimi', 'sashimi', 'sashimi'])}<span class="pic-txt">${name('sashimi')}3枚</span>${pts(sashimi)}`),
            line(`${minis(['sashimi', 'sashimi'])}${mark(false, `${name('sashimi')}2枚は${lone}点`)}`)
        ]));
    },

    // 餃子：枚数が増えるほど点が増える
    dumpling: () => {
        const cols = [1, 2, 3, 4, 5];
        return row(`<table class="pic-table"><thead><tr><th>${mini('dumpling')}</th>${cols.map(n => `<th>${n}${n === 5 ? '+' : ''}枚</th>`).join('')}</tr></thead><tbody><tr><th>点</th>${cols.map(n => `<td>${cardScores(entries(n, 'dumpling')).dumpling}</td>`).join('')}</tr></tbody></table>`);
    },

    // 巻き寿司：●の数が最多で6点、2番目で3点
    maki: () => {
        const players = [['あなた', ['maki3', 'maki2']], ['Aさん', ['maki3']], ['Bさん', ['maki1']]];
        const icons = players.map(([, types]) => makiIcons(types.map(type => ({ type }))));
        const scores = makiScores(icons);
        return row(stack(players.map(([who, types], i) => line(`<span class="pic-who">${who}</span>${minis(types)}<span class="pic-txt">●${icons[i]}</span>${arrow}${pts(scores[i])}`))));
    },

    // プリン：ゲームの終わりに、最多でプラス・最少でマイナス
    pudding: () => {
        const counts = [3, 1, 0];
        const scores = puddingScores(counts);
        const who = ['あなた', 'Aさん', 'Bさん'];
        return row(stack(counts.map((n, i) => line(`<span class="pic-who">${who[i]}</span><span class="pic-minis pic-wide">${n ? Array.from({ length: n }, () => mini('pudding')).join('') : note('なし')}</span>${arrow}${pts(scores[i])}`))));
    },

    // わさび：あとに取ったにぎりが3倍。にぎりが先なら3倍にならない
    wasabi: () => {
        const tripled = cardScores([{ type: 'wasabi', nigiri: 'salmon' }]).nigiri;
        const plain = cardScores([{ type: 'salmon' }, { type: 'wasabi' }]).nigiri;
        return row(stack([
            line(`${minis(['wasabi'])}<span class="pic-arrow" aria-hidden="true">＋</span>${minis(['salmon'])}${arrow}${mini('wasabi', 'salmon')}${pts(tripled)}`),
            line(`${minis(['salmon'])}<span class="pic-arrow" aria-hidden="true">＋</span>${minis(['wasabi'])}${arrow}${pts(plain)}${mark(false, '3倍にならない')}`)
        ]));
    },

    // 箸：あとの番に2枚を取り、箸は手札に戻して次の人へ
    chopsticks: () => row(`${unit(card('chopsticks'), '前の箸')}${arrow}${unit(`<div class="pic-cards">${card('tempura', 'pic-pick')}${card('tempura', 'pic-pick')}</div>`, '2枚取る')}${arrow}${unit(card('chopsticks'), '戻す')}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
