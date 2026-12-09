/**
 * 遊び方の図：盤と同じ部品（場所のタイル・人のコマ・サイコロ・道具・文明カード・建物）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：place / gather / feed / tool / civ / culture / mult / end
 */

import { sym, amountHtml, civCardHtml, buildingFaceHtml, dieHtml } from './art.js';
import { CIV_CARDS, BUILDINGS, GATHER, PLACE_NAME, STARVE_PENALTY, CIV_SLOTS, MULTIPLIER_NAME } from './cards.js';
import { cultureScore } from './scoring.js';

// ui.js の COLORS と同じ（ui.js は読み込むと画面を作り始めるので、ここに写す）
const COLORS = ['#d9473b', '#3d7dd8', '#3c9f4b', '#e2b72a'];

// ui.js の tokensHtml と同じ形（人のコマ。2人以上は数を添える）
const tok = (seat, n = 1) => `<span class="tok" style="--c:${COLORS[seat]}">${sym('person')}${n > 1 ? `<b>${n}</b>` : ''}</span>`;
// ui.js の盤の場所のタイル（資源を集める場所）
const gatherTile = (place, toks = '', extra = '') => {
    const g = GATHER[place];
    return `<div class="tile gather ${extra}"><span class="tile-head">${sym(g.resource, 'big')}<span class="div">÷${g.divisor}</span></span><span class="tile-name">${PLACE_NAME[place]}</span><span class="toks">${toks}</span></div>`;
};
const bld = (id, extra = '') => `<div class="bld small ${extra}"><span class="bld-face">${id === null ? '<span class="empty-stack">空</span>' : buildingFaceHtml(id)}</span></div>`;
const card = (id, opts) => civCardHtml(id, { cls: 'small', ...opts });
const findCard = (test) => CIV_CARDS.find(test).id;

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
// 部品の板（注記は板の下）
const panel = (body, note = '') => { const board = `<div class="pic-panel">${body}</div>`; return note ? `<div class="pic-labeled">${board}<span class="pic-note">${note}</span></div>` : board; };
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const NG = '<span class="pic-mark ng" aria-label="できない">✕</span>';

// 例のカード
const CULTURE_CARDS = ['pottery', 'healing', 'music'].map(k => findCard(c => c.bottom.culture === k));
const CULTURE_SECOND = findCard(c => c.bottom.culture === 'pottery' && c.id !== CULTURE_CARDS[0]);
const FARMERS = [2, 1].map(n => findCard(c => c.bottom.mult === 'farmer' && c.bottom.n === n));

const SCENES = {
    // 人を置く：1か所に1人以上。同じ場所に2回は置けない
    place: () => row(`${panel(`${gatherTile('forest', `${tok(0, 2)}${tok(1)}`)}<span class="pic-stack pic-ng">${tok(0)}${NG}</span>`)}${caption([
        '赤が森に2人、青が1人',
        '赤はもう森には足せない',
        '次の番は、ほかの場所へ'
    ])}`),

    // 資源を集める：置いた人数ぶんサイコロを振り、合計を割る
    gather: () => {
        const dice = [5, 3, 4];
        const sum = dice.reduce((s, d) => s + d, 0);
        const g = GATHER.forest;
        return row(`${panel(gatherTile('forest', tok(0, dice.length)))}${arrow}<div class="pic-stack"><span class="pic-dice">${dice.map(d => dieHtml(d)).join('')}</span><span class="pic-sum">${sum} ÷ ${g.divisor} ${arrow} ${amountHtml(g.resource, Math.floor(sum / g.divisor), 'gain')}</span></div>${caption([`${dice.length}人なら${dice.length}個振る`, '余りは切り捨て'])}`);
    },

    // 食べさせる：人1人に食料1つ。足りなければ −10点
    feed: () => row(`${panel(`${amountHtml('person', 5, 'people')}${arrow}${amountHtml('food', 5)}`, '人5人なら食料5つ')}${caption([
        `${sym('agri')} 畑の段の分だけ、先に食料が入る`,
        `足りないと資源で払うか −${STARVE_PENALTY}点`
    ])}`),

    // 道具：サイコロの合計に道具の値を足す
    tool: () => {
        const dice = [3, 4];
        const sum = dice.reduce((s, d) => s + d, 0);
        const toolValue = 1;
        const g = GATHER.clay;
        return row(`<div class="pic-stack"><span class="pic-dice">${dice.map(d => dieHtml(d)).join('')}<span class="pic-plus">+</span><span class="tooltile big on">${toolValue}</span></span><span class="pic-sum">${sum} + ${toolValue} = ${sum + toolValue} ÷ ${g.divisor} ${arrow} ${amountHtml(g.resource, Math.floor((sum + toolValue) / g.divisor), 'gain')}</span></div>${caption([
            `粘土採り場（÷${g.divisor}）で ${sum} なら粘土${Math.floor(sum / g.divisor)}つ`,
            `道具 ${toolValue} を足すと ${sum + toolValue}、粘土${Math.floor((sum + toolValue) / g.divisor)}つ`
        ])}`);
    },

    // 文明カード：左ほど高い。右端は資源1つ
    civ: () => {
        // 3点・食料2・食料5・畑+1（緑と砂色をまぜる）
        const ids = [
            findCard(c => c.top.kind === 'points' && c.bottom.mult),
            findCard(c => c.top.kind === 'food' && c.top.n === 2),
            findCard(c => c.top.kind === 'food' && c.top.n === 5),
            findCard(c => c.top.kind === 'agri' && c.bottom.culture)
        ];
        const cards = ids.map((id, i) => card(id, { cost: CIV_SLOTS - i })).join('');
        return row(`${panel(cards, `左から資源 ${Array.from({ length: CIV_SLOTS }, (_, i) => CIV_SLOTS - i).join('・')} つ`)}${caption(['●の数だけ資源を払う', '食料では払えない'])}`, 'pic-stack');
    },

    // 文化の得点：違う種類の組ごとに、種類の数の2乗
    culture: () => {
        const first = cultureScore(CULTURE_CARDS);
        const second = cultureScore([CULTURE_SECOND]);
        return row(`${panel(`${CULTURE_CARDS.map(id => card(id)).join('')}<span class="pic-gap"></span>${card(CULTURE_SECOND)}`, `${CULTURE_CARDS.length}種の組 ＋ 2枚目は次の組`)}${caption([
            `${CULTURE_CARDS.length}×${CULTURE_CARDS.length} = ${first}点 ＋ 1×1 = ${second}点`,
            `合わせて ${first + second}点`
        ])}`, 'pic-stack');
    },

    // 職業の得点：人の数 × もとになる数
    mult: () => {
        const people = FARMERS.reduce((s, id) => s + CIV_CARDS[id].bottom.n, 0);
        const agri = 4;
        return row(`${panel(FARMERS.map(id => card(id)).join(''), MULTIPLIER_NAME.farmer)}${caption([
            `農民 ${people}人`,
            `${sym('agri')} 畑が${agri}段なら`,
            `${people} × ${agri} = ${people * agri}点`
        ])}`);
    },

    // 終わり：建物の山が1つでも空になったら、そのラウンドで終了
    end: () => row(`${panel(`${bld(BUILDINGS[0].id)}${bld(BUILDINGS[5].id)}${bld(null, 'pic-out')}`)}${caption([
        '建物の山が1つ空になったら',
        'そのラウンドの終わりに終了'
    ])}`)
};

export const pic = (name) => SCENES[name]();
