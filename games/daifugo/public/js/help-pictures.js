/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：titles / strength / shapes / follow / stairs / exchange / revolution / bind
 * 出せる・出せないの印や点は、ゲームの判定（analyzePlay・whyNot・lockFrom・pointsFor など）から計算する
 */

import { cardHtml, suitIcon } from './art.js';
import {
    JOKER, REVOLUTION_COUNT, SEQUENCE_MIN, analyzePlay, whyNot, lockFrom, shapeText, titlesFor, pointsFor, exchangePairs, normalizeRules
} from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const row = (cards, cls = '') => `<span class="pic-row ${cls}">${cards.map(c => cardHtml(c, { cls: 'sm' })).join('')}</span>`;
const group = (cards, text = '', mark = '') => `<div class="pic-card">${row(cards)}${mark}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const okMark = (text) => `<span class="pic-mark ok">○ ${text}</span>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const TONES = { 大富豪: 0, 富豪: 1, 平民: 2, 貧民: 3, 大貧民: 4 };
const badge = (title) => `<span class="badge b${TONES[title]}">${title}</span>`;

const rules = normalizeRules();
// 場の札 field に、cards を出せるか（lock：縛りのマーク）
const canFollow = (field, cards, { reversed = false, lock = null, rule = rules } = {}) =>
    whyNot(analyzePlay(cards, reversed), { field: analyzePlay(field, reversed), reversed, lock, rules: rule }) === null;
// 出せるかを計算して、印を付ける
const tryCards = (field, cards, okText, ngText, options) => {
    const ok = canFollow(field, cards, options);
    return `<div class="pic-card">${row(cards, ok ? '' : 'ng')}${ok ? okMark(okText) : ngMark(ngText)}</div>`;
};

const SCENES = {
    // 階級と点：あがった順（4人のとき）
    titles: () => {
        const count = 4;
        const titles = titlesFor(count);
        return pic(`${titles.map((title, place) => `<div class="pic-card">${badge(title)}<span class="pic-pts">${pointsFor(place, count)}点</span></div>`).join(arrow)}${caption(['あがった順に階級が決まる（4人のとき）', `1位は${pointsFor(0, count)}点、最下位は${pointsFor(count - 1, count)}点`])}`);
    },

    // 強さ：3 が弱く、2 が強い。ジョーカーが一番
    strength: () => pic(`<div class="pic-card">${row(['3S', '4H', '5D'])}${note('弱い')}</div><span class="pic-arrow" aria-hidden="true">…</span><div class="pic-card">${row(['KC', 'AS', '2H', JOKER])}${note('強い')}</div>${caption(['3 &lt; 4 &lt; … &lt; K &lt; A &lt; 2 &lt; ジョーカー', 'マークに強い弱いはない'])}`),

    // 形：1枚・同じ数字・階段
    shapes: () => {
        const shapes = [['7S'], ['9S', '9H'], ['4D', '5D', '6D'], ['QH', JOKER]];
        const texts = shapes.map(cards => shapeText(analyzePlay(cards)));
        return pic(`${shapes.map((cards, i) => group(cards, i === 3 ? `ジョーカー入り` : texts[i])).join('')}${caption([`階段は、同じマークで数字が続く${SEQUENCE_MIN}枚以上`, `Q とジョーカーは「${texts[3]}」になる`])}`);
    },

    // 場に合わせる：同じ形・同じ枚数で、強い札
    follow: () => {
        const field = ['7S', '7H'];
        return pic(`${group(field, '場')}${arrow}${tryCards(field, ['9D', '9C'], '出せる', '出せない')}${tryCards(field, ['5S', '5D'], '出せる', '弱い')}${tryCards(field, ['KD'], '出せる', '枚数が違う')}${caption(['場が2枚なら、同じ数字の2枚で、7 より強い札を出す'])}`);
    },

    // 階段どうし：いちばん弱い札が、場のいちばん強い札より強い
    stairs: () => {
        const field = ['4S', '5S', '6S'];
        return pic(`${group(field, '場')}${arrow}${tryCards(field, ['7D', '8D', '9D'], '出せる', '出せない')}${tryCards(field, ['5H', '6H', '7H'], '出せる', '5 が 6 より弱い')}${caption(['出す階段の一番弱い札が、場の階段の一番強い札（6）より強いこと'])}`);
    },

    // 交換：大貧民は強い2枚、大富豪は好きな2枚
    exchange: () => {
        const titles = titlesFor(4);
        const [top, second] = exchangePairs([0, 1, 2, 3]);
        return pic(`<div class="pic-stack">
            <div class="pic-line">${badge(titles[top.poor])}${row(['2S', JOKER])}${arrow}${badge(titles[top.rich])}</div>
            <div class="pic-line">${badge(titles[top.rich])}${row(['4C', '6D'])}${arrow}${badge(titles[top.poor])}</div>
        </div>${caption([`${titles[top.poor]}は<b>強い${top.count}枚</b>を渡し、${titles[top.rich]}は好きな${top.count}枚を返す`, `${titles[second.poor]}と${titles[second.rich]}は${second.count}枚ずつ`])}`);
    },

    // 革命：同じ数字を4枚以上で、強さが逆になる
    revolution: () => {
        const four = ['6S', '6H', '6D', '6C'];
        const play = analyzePlay(four);
        const happens = play.type === 'group' && play.count >= REVOLUTION_COUNT;
        // 革命のあとは、5 が 9 に勝つ
        const after = canFollow(['9S'], ['5H'], { reversed: happens });
        return pic(`${group(four, `同じ数字の${REVOLUTION_COUNT}枚`)}${arrow}<div class="pic-card"><span class="flag rev">革命中</span>${note('強さが逆')}</div><div class="pic-card">${row(['9S', '5H'])}${after ? okMark('5 が 9 に勝つ') : ngMark('5 は 9 に負ける')}</div>${caption(['3 が一番強く、2 が一番弱くなる', 'ジョーカーは一番強いまま'])}`);
    },

    // 縛り：同じマークが続いたら、そのマークだけ
    bind: () => {
        const rule = { ...rules, bind: true };
        const lock = lockFrom(analyzePlay(['5S']), analyzePlay(['9S']));
        const flag = lock ? `<span class="flag bind">縛り${lock.map(s => suitIcon(s)).join('')}</span>` : '';
        return pic(`${group(['5S'], '場')}${arrow}${group(['9S'], '同じマーク')}${arrow}<div class="pic-card">${flag}${note('流れるまで')}</div>${tryCards(['9S'], ['JH'], '出せる', 'ハートは出せない', { lock, rule })}${tryCards(['9S'], ['QS'], '出せる', '出せない', { lock, rule })}${caption(['スペードが続いたので、スペードだけ出せる'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
