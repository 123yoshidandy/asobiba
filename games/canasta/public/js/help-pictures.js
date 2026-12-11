/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：flow / meld / wild / canasta / initial / pile / score
 * 組になるか・カナスタの点・はじめの組の点・山を取れるか・得点は、ゲームの判定（evaluateMeld・canastaBonus・minMeldFor・pileTakeProblem・scoreHand）から計算する
 */

import { cardHtml, backHtml } from './art.js';
import {
    HAND_SIZE, OUT_BONUS, evaluateMeld, canastaBonus, minMeldFor, pileTakeProblem, scoreHand, cardPoints, handPoints, meldPoints
} from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const row = (cards, { cls = '' } = {}) => `<span class="pic-row ${cls}">${cards.map(c => cardHtml(c, { cls: 'sm' })).join('')}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const okMark = (text) => `<span class="pic-mark ok">○ ${text}</span>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const block = (inner, text = '') => `<div class="pic-card">${inner}${note(text)}</div>`;

// cards を1つの組として出せるかを、判定で調べる（rank は先頭の札の数字）
const tryMeld = (cards, okText, ngText, melds = []) => {
    const rank = cards.find(c => c[0] !== '2' && c[0] !== 'X')?.[0] ?? cards[0][0];
    const result = evaluateMeld({ hand: cards, melds, minMeld: 0 }, [{ rank, cards }]);
    return block(`${row(cards, { cls: result.ok ? '' : 'ng' })}${result.ok ? okMark(okText) : ngMark(ngText)}`);
};

const sevenK = ['KS0', 'KH0', 'KD0', 'KC0', 'KS1', 'KH1', 'KD1'];

const SCENES = {
    // 番の流れ：取る → 出す → 捨てる
    flow: () => pic(`${block(`<span class="pic-row">${backHtml('sm')}${cardHtml('9H0', { cls: 'sm' })}</span>`, '①山札か山を取る')}${arrow}${block(row(['KS0', 'KH0', 'KD0']), '②組を出す')}${arrow}${block(row(['4C0']), '③1枚捨てる')}${caption([`はじめの手札は${HAND_SIZE}枚`, '出すのは何回でも。捨てて、番を終える'])}`),

    // 組：同じ数字の3枚以上
    meld: () => pic(`${tryMeld(['7S0', '7H0', '7D0'], '3枚', '')}${tryMeld(['KS0', 'KH0', 'KD0', 'KC0', 'KS1'], '何枚でも', '')}${tryMeld(['7S0', '7H0'], '', '2枚では組にならない')}${tryMeld(['7S0', '8H0', '9D0'], '', '数字が違う')}${tryMeld(['3S0', '3C0', '3D0'], '', '3は組にできない')}`),

    // ワイルド：半分より少なく、3枚まで
    wild: () => pic(`${tryMeld(['KS0', 'KH0', '2S0'], '本物2・ワイルド1', '')}${tryMeld(['KS0', 'KH0', 'KD0', '2S0', 'XJ0'], '本物3・ワイルド2', '')}${tryMeld(['KS0', 'KH0', '2S0', 'XJ0'], '', 'ワイルドが半分')}${tryMeld(['KS0', 'KH0', 'KD0', 'KC0', 'KS1', 'KH1', '2S0', '2H0', 'XJ0', 'XJ1'], '', 'ワイルドは3枚まで')}${caption(['ワイルドは、2とジョーカー', '本物の札より少なく、3枚まで'])}`),

    // カナスタ：7枚以上
    canasta: () => {
        const natural = { rank: 'K', cards: sevenK };
        const mixed = { rank: 'K', cards: [...sevenK.slice(0, 6), '2S0'] };
        const six = { rank: 'K', cards: sevenK.slice(0, 6) };
        return pic(`${block(row(natural.cards, { cls: 'lap' }), `ナチュラル +${canastaBonus(natural)}点`)}${block(row(mixed.cards, { cls: 'lap' }), `ワイルド入り +${canastaBonus(mixed)}点`)}${block(row(six.cards, { cls: 'lap' }), 'あと1枚でカナスタ')}${caption(['7枚以上の組がカナスタ', 'ワイルドなしのほうが、ボーナスが大きい'])}`);
    },

    // はじめの組：持ち点で決まる点以上
    initial: () => {
        const kings = ['KS0', 'KH0', 'KD0'];
        const aces = ['AS0', 'AH0', 'AD0'];
        const low = evaluateMeld({ hand: kings, melds: [], minMeld: minMeldFor(0) }, [{ rank: 'K', cards: kings }]);
        const high = evaluateMeld({ hand: [...kings, ...aces], melds: [], minMeld: minMeldFor(0) }, [{ rank: 'K', cards: kings }, { rank: 'A', cards: aces }]);
        return pic(`${block(`${row(kings)}${low.ok ? okMark('出せる') : ngMark(`${handPoints(kings)}点 < ${minMeldFor(0)}点`)}`)}${block(`${row([...kings, ...aces])}${high.ok ? okMark(`${handPoints([...kings, ...aces])}点 ≧ ${minMeldFor(0)}点`) : ngMark('足りない')}`)}${caption([
            `持ち点 0〜1499：<b>${minMeldFor(0)}点</b>以上　1500〜2999：<b>${minMeldFor(1500)}点</b>以上`,
            `3000以上：<b>${minMeldFor(3000)}点</b>以上　マイナス：<b>${minMeldFor(-1)}点</b>以上`,
            '複数の組を合わせた点で数える（ボーナスは数えない）'
        ])}`);
    },

    // 山を取る：使えるとき・止め・凍結
    pile: () => {
        const own = [{ rank: 'K', cards: ['KS0', 'KH0', 'KD0'] }];
        const check = (pile, melds, group) => !pileTakeProblem({ pile, melds }, [group]);
        const take1 = check(['4D0', '9C0', 'KS1'], own, { rank: 'K', cards: [] });
        const take2 = check(['4D0', '9C0', 'KS1'], [], { rank: 'K', cards: ['KH1', 'KD1'] });
        const block3 = check(['4D0', '9C0', '3S0'], own, { rank: 'K', cards: [] });
        const frozen = check(['4D0', '2C0', 'KS1'], own, { rank: 'K', cards: [] });
        return pic(`${block(row(['4D0', '9C0', 'KS1']), take1 ? '自分のKの組に足せる' : '')}${block(row(['KH1', 'KD1']), take2 ? '手札のペアと新しい組' : '')}${block(row(['4D0', '9C0', '3S0']), block3 ? '' : '黒の3が上：止め')}${block(row(['4D0', '2C0', 'KS1']), frozen ? '' : 'ワイルドが入ると凍結')}${caption([
            take1 ? '上の札を組に使えると、山ぜんぶを手札に取れる' : '',
            '黒の3・ワイルドが上のときは取れない',
            '凍結：手札のナチュラル2枚と、新しい組を作る'
        ].filter(Boolean))}`);
    },

    // 点の数え方
    score: () => {
        const melds = [{ rank: 'K', cards: sevenK }, { rank: 'A', cards: ['AS0', 'AH0', 'AD0'] }];
        const s = scoreHand({ melds, red3: ['3H0', '3D0'], hand: ['4S0', 'KC1'], out: true });
        const sum = (n) => `${n > 0 ? '+' : ''}${n}`;
        return pic(`${block(`<span class="pic-line"><span class="pic-pts">${sum(s.meld)}</span>${okMark('組の札')}</span>`, `K×7（${meldPoints(melds[0])}）＋A×3（${meldPoints(melds[1])}）`)}${block(`<span class="pic-line"><span class="pic-pts">${sum(s.canasta)}</span>${okMark('カナスタ')}</span>`, 'ナチュラルの K')}${block(`<span class="pic-line"><span class="pic-pts">${sum(s.red3)}</span>${okMark('赤の3')}</span>`, '2枚×100点')}${block(`<span class="pic-line"><span class="pic-pts">${sum(s.out)}</span>${okMark('上がり')}</span>`, `上がった人に${OUT_BONUS}点`)}${block(`<span class="pic-line"><span class="pic-pts">${sum(-s.hand)}</span>${ngMark('手札')}</span>`, `残った札 ${cardPoints('4S0')}＋${cardPoints('KC1')}点`)}${caption([`合計 <b>${sum(s.total)}点</b>`, 'ジョーカー50・2とA 20・8〜K 10・4〜7 5'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
