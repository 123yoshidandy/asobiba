/**
 * 遊び方の図：画面と同じ商人カード・得点カード・香辛料の粒・数の札（art.js）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：trade / upgrade / take / rest / claim / coins / limit / score
 */

import { merchantHtml, pointHtml, coinHtml, cubeHtml } from './art.js';
import { SPICES, MERCHANTS, POINT_CARDS, CARAVAN_LIMIT, GOLD_POINTS, SILVER_POINTS } from './game.js';

const merchantId = (code) => MERCHANTS.find(m => m.code === code).id;
const pointId = (points, letters) => POINT_CARDS.find(c => c.points === points && c.cost.join() === SPICES.map(s => [...letters].filter(x => x === s).length).join()).id;
const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const mcard = (code, text = '') => `<div class="pic-card pic-m">${merchantHtml(merchantId(code))}${note(text)}</div>`;
const pcard = (id, text = '', coin = null, cls = '') => `<div class="pic-card pic-p">${pointHtml(id, { coin, cls })}${note(text)}</div>`;
// ui.js の renderMine と同じ数の札（色ごとの個数）。before と違う色は up・down の枠で示す
const caravan = (spices, before = null, text = '') => `<div class="pic-card"><span class="chips">${spices.map((n, c) => {
    const diff = before ? n - before[c] : 0;
    return `<span class="chip big s${c} ${n === 0 ? 'zero' : ''} ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}">${n}</span>`;
}).join('')}</span>${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines, wide = true) => `<div class="pic-cap ${wide ? 'wide' : ''}">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ng = '<span class="pic-mark ng">✕</span>';

const SCENES = {
    // 交換：香辛料がある限り何回でも続けて使える
    trade: () => pic(`${caravan([4, 0, 0, 0], null, '手持ち')}${arrow}${mcard('T:YY>G', '×2回')}${arrow}${caravan([0, 0, 2, 0], [4, 0, 0, 0], '2回後')}${caption(['交換：黄2個を緑1個に。香辛料がある限り、何回でも続けて使える'])}`),

    // 格上げ：香辛料を1段ずつ上げる（同じ香辛料を続けて上げてもよい）
    upgrade: () => pic(`${caravan([3, 0, 0, 0], null, '手持ち')}${arrow}${mcard('U2', '2回まで')}${arrow}${caravan([1, 2, 0, 0], [3, 0, 0, 0], '黄を2回')}${caption(['格上げ：香辛料を1段ずつ上げる。同じ香辛料を続けて上げてもよい'])}`),

    // 取る：取ったカードより左のカードに、香辛料を1個ずつ置いていく（ui.js の renderMarket と同じ並び）
    take: () => {
        const slot = (code, cost, cubes = '', cls = '') => `<div class="pic-slot"><span class="m-cost">${cost}</span>${merchantHtml(merchantId(code), { cls })}<span class="m-spices">${cubes}</span></div>`;
        return pic(`${slot('P:YR', '無料', cubeHtml(0, 'ghost'))}${slot('T:YY>RR', '1個', cubeHtml(1, 'ghost'))}${slot('P:G', '2個', '', 'selected')}${slot('U3', '3個')}${caption(['3番目のカードを取る。左の2枚に、手持ちの香辛料を1個ずつ置く（点線の粒）。取ったカードの上に香辛料があればもらえる'])}`);
    },

    // 休む：使用済みのカードを全部手札に戻す
    rest: () => pic(`<div class="pic-card"><span class="pic-pair">${mcard('P:YY')}${mcard('U2')}</span>${note('使用済み')}</div>${arrow}<div class="pic-card"><span class="pic-pair">${mcard('P:YY')}${mcard('U2')}</span>${note('手札')}</div>${caption(['休む：使用済みのカードを全部手札に戻す'], false)}`),

    // 買う：描かれた香辛料を払って、得点カードを取る
    claim: () => pic(`${caravan([3, 2, 0, 0], null, '手持ち')}${arrow}${pcard(pointId(6, 'YYRR'), '買う')}${caption(['買う：得点カードの香辛料（黄2・赤2）を払って、カードを取る（残りは黄1）'])}`),

    // 金貨・銀貨：左端は金貨、2番目は銀貨ももらえる
    coins: () => pic(`${pcard(pointId(8, 'YYGG'), '左端', 'gold')}${pcard(pointId(10, 'RRGG'), '2番目', 'silver')}${pcard(pointId(11, 'YYGGG'), '3番目〜')}${caption([`左端のカードは金貨（${GOLD_POINTS}点）、2番目は銀貨（${SILVER_POINTS}点）もつく`, '金貨が尽きたら、銀貨が左端に移る'])}`),

    // キャラバンは10個まで：手番の終わりに超えていたら、選んで戻す
    limit: () => pic(`${caravan([5, 4, 2, 1], null, `12個 ${ng}`)}${arrow}${caravan([4, 3, 2, 1], [5, 4, 2, 1], `${CARAVAN_LIMIT}個`)}${caption([`香辛料は${CARAVAN_LIMIT}個まで。手番の終わりに超えていたら、選んで2個戻す`])}`),

    // 得点：得点カードの点＋金貨・銀貨＋黄以外の香辛料1個1点
    score: () => {
        const cards = [pointId(8, 'YYGG'), pointId(10, 'RRGG')];
        const spices = [2, 2, 1, 0];
        const cardPoints = cards.reduce((s, id) => s + POINT_CARDS[id].points, 0);
        const spicePoints = spices[1] + spices[2] + spices[3];
        const total = cardPoints + GOLD_POINTS + SILVER_POINTS + spicePoints;
        return pic(`<div class="pic-card"><span class="pic-pair">${cards.map(id => pcard(id)).join('')}</span>${note('得点カード')}</div><div class="pic-card"><span class="pic-pair">${coinHtml('gold')}${coinHtml('silver')}</span>${note('金・銀')}</div>${caravan(spices, null, '黄は0点')}${caption([
            `${cards.map(id => POINT_CARDS[id].points).join(' + ')} ＋ 金貨${GOLD_POINTS} ＋ 銀貨${SILVER_POINTS} ＋ 黄以外${spicePoints}個 ${spicePoints} ＝ <b>${total}点</b>`
        ])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
