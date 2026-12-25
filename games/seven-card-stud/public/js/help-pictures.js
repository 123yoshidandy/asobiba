/**
 * 遊び方の図：画面と同じトランプとチップ（art.js の cardHtml・backHtml・chipHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 役の名前・勝ち負け・ブリング・インの人・金額は、ゲームの判定（evaluate・bringInKey・upScore）と定数（ANTE・BET_UNITS など）から出す
 *   場面：flow / bringin / order / bet / best / high / low / end
 */

import { cardHtml, backHtml, chipHtml } from './art.js';
import { evaluate, evaluateBest, evaluateLow, bestFive, bringInKey, upScore, ANTE, BRING_IN, BET_UNITS, MAX_RAISES, START_CHIPS } from './game.js';

const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const row = (body) => `<span class="pic-row">${body}</span>`;
const ups = (list, { dim = [] } = {}) => list.map(c => cardHtml(c, { cls: dim.includes(c) ? 'dim' : '' })).join('');
const downs = (n) => Array.from({ length: n }, () => backHtml()).join('');
const chips = (n) => `<span class="pic-chips">${chipHtml()}<b>${n}</b></span>`;

// 役の見本（役の名前は evaluate から出す）
const SAMPLES = {
    9: ['TS', 'JS', 'QS', 'KS', 'AS'], 8: ['5H', '6H', '7H', '8H', '9H'], 7: ['9S', '9H', '9D', '9C', 'KD'],
    6: ['QS', 'QH', 'QD', '4C', '4S'], 5: ['2D', '7D', '9D', 'JD', 'KD'], 4: ['5S', '6D', '7C', '8H', '9S'],
    3: ['8S', '8H', '8D', 'KC', '3S'], 2: ['JS', 'JD', '5C', '5H', 'AD'], 1: ['TS', 'TH', '7D', '4C', '2S'], 0: ['AS', 'JD', '8C', '5H', '3D']
};
const rows = (categories) => `<div class="pic-stack">${categories.map(category => {
    const ev = evaluate(SAMPLES[category]);
    return `<div class="pic-line">${row(ups(SAMPLES[category]))}<span class="pic-name">${ev.name}</span></div>`;
}).join('')}</div>`;

// 7枚の手：役に使う5枚の外を暗くして、役の名前を添える
const sevenLine = (cards, { win = false, razz = false } = {}) => {
    const best = bestFive(cards, razz);
    const ev = razz ? evaluateLow(cards) : evaluateBest(cards);
    return `<div class="pic-line ${win ? 'won' : ''}">${row(ups(cards, { dim: cards.filter(c => !best.cards.includes(c)) }))}<span class="pic-name">${ev.name}${win ? ' <b class="pic-mark ok">勝ち</b>' : ''}</span></div>`;
};

const SCENES = {
    // 流れ：アンテ → 3rd（伏せ2＋表1）→ 4th〜6th（表1枚ずつ）→ 7th（伏せ1枚）→ ショーダウン
    flow: () => {
        const steps = [
            ['アンテ', chips(ANTE)],
            ['3rd', row(`${downs(2)}${ups(['KS'])}`)],
            ['4th〜6th', row(ups(['9H', '9D', '2C']))],
            ['7th', row(downs(1))],
            ['勝負', row(ups(['KS', '9H', '9D', '2C', 'KD']))]
        ];
        return pic(`<ol class="pic-steps">${steps.map(([name, body], i) => `<li><b class="pic-n">${i + 1}</b><span class="pic-step">${name}</span>${body}</li>`).join('')}</ol>${caption(['伏せ2枚・表1枚から始まる', '4th〜6th は表向きで1枚ずつ。7th だけ伏せて配る', 'ベットは 3rd〜7th の5回'])}`);
    },

    // ブリング・イン：表の札がいちばん低い人が出す
    bringin: () => {
        const seats = [['CPU1', 'AH'], ['CPU2', '9D'], ['CPU3', '4C'], ['CPU4', '4D']];
        const low = seats.reduce((a, b) => (bringInKey(b[1]) < bringInKey(a[1]) ? b : a));
        return pic(`<div class="pic-stack">${seats.map(([name, card]) => `<div class="pic-line ${name === low[0] ? 'won' : ''}"><span class="pic-who">${name}</span>${row(`${downs(2)}${ups([card])}`)}${name === low[0] ? `<span class="pic-name"><b class="pic-mark ok">ブリング・イン ${BRING_IN}</b></span>` : ''}</div>`).join('')}</div>${caption(['表の札がいちばん低い人が、強制で出す', '同じ数字なら、クラブ・ダイヤ・ハート・スペードの順に低い', 'A は高い札'])}`);
    },

    // 4th 以降に最初に動く人：表の札の組み合わせがいちばん強い人
    order: () => {
        const seats = [['CPU1', ['QS', 'JD']], ['CPU2', ['KS', 'KD']], ['CPU3', ['AH', '9C']]];
        const first = seats.reduce((a, b) => (upScore(b[1]) > upScore(a[1]) ? b : a));
        return pic(`<div class="pic-stack">${seats.map(([name, cards]) => `<div class="pic-line ${name === first[0] ? 'won' : ''}"><span class="pic-who">${name}</span>${row(`${downs(2)}${ups(cards)}`)}${name === first[0] ? '<span class="pic-name"><b class="pic-mark ok">最初に動く</b></span>' : ''}</div>`).join('')}</div>${caption(['ペア・スリーカードなどで比べる（ストレート・フラッシュは見ない）', 'ペアがなければ、高い札が強い', '同じなら、親の左隣に近い人'])}`);
    },

    // ベット：チェック・ベット・コール・レイズ・フォールド
    bet: () => pic(`<div class="pic-stack">${[
        ['チェック', 'だれもベットしていないとき、何も出さずに見送る'],
        ['ベット', `だれもベットしていないとき、1単位を出す。3rd・4th は${BET_UNITS[0]}枚、5th〜7th は${BET_UNITS[1]}枚`],
        ['コール', 'ベットと同じ額を出して、続ける'],
        ['レイズ', `ベットを1単位だけ上げる。${MAX_RAISES}回まで`],
        ['フォールド', 'この手を降りる。それまでに出した分は戻らない']
    ].map(([name, text]) => `<div class="pic-line"><b class="pic-act">${name}</b><span>${text}</span></div>`).join('')}</div>`),

    // ショーダウン：7枚のうち、いちばん強い5枚の役で比べる。ラズ（variant）は、いちばん低い5枚
    best: (variant) => {
        if (variant === 'razz') {
            const a = ['8S', '6D', '4C', '2H', 'AS', 'KD', 'KC'];
            const b = ['7S', '7H', '6C', '5H', '3S', '2D', '9C'];
            const winner = evaluateLow(a).score > evaluateLow(b).score ? a : b;
            return pic(`<div class="pic-stack">${sevenLine(a, { win: winner === a, razz: true })}${sevenLine(b, { win: winner === b, razz: true })}</div>${caption(['ラズは、低い5枚で比べる（外れた2枚は暗く）', 'いちばん高い札が低いほうが勝ち'])}`);
        }
        const a = ['KS', 'KD', '4C', '4H', '9S', '2D', '7C'];
        const b = ['QS', 'QD', 'QC', '7H', '2S', 'JD', '3C'];
        const winner = evaluateBest(a).score > evaluateBest(b).score ? a : b;
        return pic(`<div class="pic-stack">${sevenLine(a, { win: winner === a })}${sevenLine(b, { win: winner === b })}</div>${caption(['7枚のうち、いちばん強い5枚で役を作る（外れた2枚は暗く）', '役が強い人がポットを取る。同じなら分ける', 'みんなが降りたときは、伏せ札を見せない'])}`);
    },

    // 役（強い順）。上の5つ
    high: () => pic(`${rows([9, 8, 7, 6, 5])}${caption(['上ほど強い', '勝負では、スートに強弱はない'])}`),

    // 役（強い順）。下の5つ
    low: () => pic(`${rows([4, 3, 2, 1, 0])}${caption(['同じ役なら、数字の大きいほうが勝ち', 'A は A-2-3-4-5 のストレートにも使える'])}`),

    // 終わり：決めた回数か、1人以外のチップが尽きたら
    end: () => {
        const standings = [['1位', 'あなた', START_CHIPS + 240], ['2位', 'CPU1', START_CHIPS - 40], ['3位', 'CPU2', START_CHIPS - 200]];
        return pic(`<div class="pic-stack">${standings.map(([rank, name, n], i) => `<div class="pic-line"><b class="pic-rank ${i === 0 ? 'best' : ''}">${rank}</b>${name}${chips(n)}</div>`).join('')}</div>${caption([`最初は全員 ${START_CHIPS}枚`, '決めた回数のあと、チップの多い順が順位', '1人以外のチップが尽きたら、そこで終わり'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](el.dataset.variant); });
}
