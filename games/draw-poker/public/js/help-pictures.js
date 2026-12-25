/**
 * 遊び方の図：画面と同じトランプとチップ（art.js の cardHtml・chipHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 役の名前・勝ち負け・金額は、ゲームの判定（evaluate）と定数（ANTE・BET_UNITS など）から出す
 *   場面：badugi / flow / high / low / bet / draw / showdown / tie / end
 */

import { cardHtml, backHtml, chipHtml } from './art.js';
import { evaluate, sortCards, sortBadugi, ANTE, BET_UNITS, MAX_RAISES, MAX_DRAW, MAX_DRAW_WITH_ACE, START_CHIPS } from './game.js';

const pic = (body) => `<div class="pic">${body}</div>`;
const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const item = (body, text = '') => `<div class="pic-card">${body}${note(text)}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const hand = (list, { cls = '', mark = [] } = {}) => `<span class="pic-row">${sortCards(list).map(c => cardHtml(c, { cls: mark.includes(c) ? `${cls} picked` : cls })).join('')}</span>`;
const chips = (n) => `<span class="pic-chips">${chipHtml()}<b>${n}</b></span>`;

// 役の見本（役の名前は evaluate から出す）
const SAMPLES = {
    9: ['TS', 'JS', 'QS', 'KS', 'AS'], 8: ['5H', '6H', '7H', '8H', '9H'], 7: ['9S', '9H', '9D', '9C', 'KD'],
    6: ['QS', 'QH', 'QD', '4C', '4S'], 5: ['2D', '7D', '9D', 'JD', 'KD'], 4: ['5S', '6D', '7C', '8H', '9S'],
    3: ['8S', '8H', '8D', 'KC', '3S'], 2: ['JS', 'JD', '5C', '5H', 'AD'], 1: ['TS', 'TH', '7D', '4C', '2S'], 0: ['AS', 'JD', '8C', '5H', '3D']
};
const rows = (categories) => `<div class="pic-stack">${categories.map(category => {
    const ev = evaluate(SAMPLES[category]);
    return `<div class="pic-line">${hand(SAMPLES[category])}<span class="pic-name">${ev.name}</span></div>`;
}).join('')}</div>`;

const SCENES = {
    // バドゥーギ：枚数の多い手が勝ち、同じ枚数なら小さいほうが勝ち
    badugi: () => {
        const rows4 = [['AS', '2H', '3D', '4C'], ['5S', '7H', '9D', 'KC'], ['AS', '2H', '3D', '4D'], ['AS', 'AH', '2D', '2C']];
        return pic(`<div class="pic-stack">${rows4.map(cards => `<div class="pic-line"><span class="pic-row">${sortBadugi(cards).map(c => cardHtml(c)).join('')}</span><span class="pic-name">${evaluate(cards, 'badugi').label}</span></div>`).join('')}</div>${caption(['上ほど強い', '4枚そろった手（バドゥーギ）は、どんな3枚の手にも勝つ', '数やマークが重なる札は、数えない'])}`);
    },

    // 流れ：アンテ → 配る → ベット → 交換 → ベット → ショーダウン
    flow: () => {
        const steps = [['アンテ', chips(ANTE)], ['配る', hand(['AS', 'KD', '7C', '7H', '2S'])], [`ベット`, chips(BET_UNITS[0])], ['交換', hand(['AS', 'KD', '2S'], { mark: ['AS', 'KD', '2S'] })], [`ベット`, chips(BET_UNITS[1])], ['勝負', hand(['7C', '7H', '7D', 'AS', 'KD'])]];
        return pic(`<ol class="pic-steps">${steps.map(([name, body], i) => `<li><b class="pic-n">${i + 1}</b><span class="pic-step">${name}</span>${body}</li>`).join('')}</ol>${caption(['全員がアンテを出し、5枚ずつ配る', 'ベット → 札の交換 → ベット → ショーダウン'])}`);
    },

    // 役（強い順）。上の5つ
    high: () => pic(`${rows([9, 8, 7, 6, 5])}${caption(['上ほど強い', 'スートに強弱はない'])}`),

    // 役（強い順）。下の5つ
    low: () => pic(`${rows([4, 3, 2, 1, 0])}${caption(['同じ役なら、数字の大きいほうが勝ち', 'A は A-2-3-4-5 のストレートにも使える'])}`),

    // ベット：チェック・ベット・コール・レイズ・フォールド
    bet: () => pic(`<div class="pic-stack">${[
        ['チェック', 'だれもベットしていないとき、何も出さずに見送る'],
        [`ベット ${BET_UNITS[0]}`, `だれもベットしていないとき、${BET_UNITS[0]}枚を出す（2回目は${BET_UNITS[1]}）`],
        ['コール', 'ベットと同じ額を出して、続ける'],
        ['レイズ', `ベットを1単位だけ上げる。${MAX_RAISES}回まで`],
        ['フォールド', 'この手を降りる。それまでに出した分は戻らない']
    ].map(([name, text]) => `<div class="pic-line"><b class="pic-act">${name}</b><span>${text}</span></div>`).join('')}</div>`),

    // 交換：捨てる札を選び、同じ枚数を引く
    draw: () => {
        const before = ['AS', 'AD', '9C', '5H', '2D'];
        const out = ['9C', '5H', '2D'];
        const after = ['AS', 'AD', 'AH', 'KC', '5S'];
        return pic(`${item(hand(before, { mark: out }), '捨てる札を選ぶ')}${arrow}${item(hand(after), '同じ枚数を引く')}${caption([`替えられるのは <b>${MAX_DRAW}枚</b>まで（<b>A</b> を持っていれば ${MAX_DRAW_WITH_ACE}枚）`, '替えなくてもよい。何枚替えたかは、みんなに見える'])}`);
    },

    // ショーダウン：開いた手の強さで決まる。降りた人の札は見せない
    showdown: () => {
        const a = ['KS', 'KD', '4C', '4H', '9S'];
        const b = ['QS', 'QD', 'QC', '7H', '2S'];
        const winner = evaluate(a).score > evaluate(b).score ? 'a' : 'b';
        const row = (cards, name, win) => `<div class="pic-line ${win ? 'won' : ''}">${hand(cards)}<span class="pic-name">${evaluate(cards).name}${win ? ' <b class="pic-mark ok">勝ち</b>' : ''}</span></div>`;
        return pic(`<div class="pic-stack">${row(a, 'A', winner === 'a')}${row(b, 'B', winner === 'b')}<div class="pic-line dim"><span class="pic-row">${backHtml()}${backHtml()}${backHtml()}${backHtml()}${backHtml()}</span><span class="pic-name"><b class="pic-mark ng">降り</b> 札は見せない</span></div></div>${caption(['残った人が札を開き、強い役の人がポットを取る', 'みんなが降りて1人になったときも、札は見せない'])}`);
    },

    // 同点：ポットを分ける
    tie: () => {
        const a = ['KS', 'KD', '8C', '5H', '2S'];
        const b = ['KH', 'KC', '8D', '5S', '2D'];
        const same = evaluate(a).score === evaluate(b).score;
        const pot = 80;
        return pic(`${item(hand(a))}${item(hand(b))}${caption([...(same ? ['<span class="pic-mark ok">同点</span> 役も数字も同じ'] : []), `ポット ${pot} は、${pot / 2} ずつに分ける`, '余りの1枚は、親の左隣に近い人へ'])}`);
    },

    // 終わり：決めた回数か、1人以外のチップが尽きたら
    end: () => {
        const standings = [['1位', 'あなた', START_CHIPS + 240], ['2位', 'CPU1', START_CHIPS - 40], ['3位', 'CPU2', START_CHIPS - 200]];
        return pic(`<div class="pic-stack">${standings.map(([rank, name, n], i) => `<div class="pic-line"><b class="pic-rank ${i === 0 ? 'best' : ''}">${rank}</b>${name}${chips(n)}</div>`).join('')}</div>${caption([`最初は全員 ${START_CHIPS}枚`, '決めた回数のあと、チップの多い順が順位', '1人以外のチップが尽きたら、そこで終わり'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
