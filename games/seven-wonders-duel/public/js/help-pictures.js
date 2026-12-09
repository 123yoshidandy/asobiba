/**
 * 遊び方の図：盤と同じカード（cardHtml・cardBackHtml）と軍事の列（ui.js の renderMilitary と同じクラス）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の <div data-pic="名前"> に renderHelpPictures(root) で中身を入れる
 *   場面：take / actions / buy / chain / military / science
 */

import { cardHtml, cardBackHtml, coinHtml, vpHtml, resourceIcon, scienceIcon, tokenHtml } from './art.js';
import { CARDS, MILITARY_TOKENS, MILITARY_WIN, militaryPoints } from './cards.js';

const face = (key, { note = '', extra = '', opts = {} } = {}) => `<div class="pic-card"><div class="pic-face ${extra}">${cardHtml(key, opts)}</div>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const arrow = (ch = '→') => `<span class="pic-arrow" aria-hidden="true">${ch}</span>`;
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const act = (label, body) => `<div class="pic-act"><span class="pic-tag">${label}</span><span>${body}</span></div>`;
const ng = '<span class="pic-mark ng" aria-hidden="true">✕</span>';

// 並びの一部（時代I の下の2行）：上の行は裏で、下の行に覆われている
const PW = 46, PH = Math.round(PW * 1.25), STEP = PH / 2, GAP = 4;
const slot = (x, r, inner, extra = '') => `<div class="pic-slot ${extra}" style="left:${x * (PW + GAP) / 2}px;top:${r * STEP}px;z-index:${r + 1}">${inner}</div>`;
const takeScene = () => {
    const top = [1, 3].map(x => slot(x, 0, cardBackHtml(1, 'age'), 'covered')).join('');
    const bottom = [['lumberYard', 0], ['baths', 2], ['stable', 4]].map(([k, x]) => slot(x, 1, cardHtml(k, { name: false }), 'open')).join('');
    const width = 3 * PW + 2 * GAP;
    return `<div class="pic-pyramid" style="width:${width}px;height:${PH + STEP}px">${top}${bottom}<span class="pic-ng-at" style="left:${(PW + GAP) / 2 + PW / 2 - 9}px;top:4px">${ng}</span></div>`;
};

// 軍事の列（ui.js の renderMilitary と同じ形。あなたが4マス進めた例）
const PAWN = 4;
const track = () => {
    const cells = [];
    for (let i = -MILITARY_WIN; i <= MILITARY_WIN; i++) {
        const token = MILITARY_TOKENS.find(t => t.at === i || -t.at === i);
        const zone = Math.abs(i) >= 6 ? 'z3' : Math.abs(i) >= 3 ? 'z2' : Math.abs(i) >= 1 ? 'z1' : 'z0';
        const side = i < 0 ? 'mine' : i > 0 ? 'theirs' : '';
        const taken = token && i > 0 && i <= PAWN;
        cells.push(`<span class="mcell ${zone} ${side} ${Math.abs(i) === MILITARY_WIN ? 'capital' : ''}">${token && !taken ? `<span class="mtoken">${token.coins}</span>` : ''}${i === PAWN ? '<span class="pawn"></span>' : ''}</span>`);
    }
    return `<div class="pic-track"><div class="track">${cells.join('')}</div><div class="pic-track-ends"><span>あなたの都</span><span>相手の都</span></div></div>`;
};

const SCENES = {
    // 手番：覆われていないカードだけ取れる
    take: () => row(`${takeScene()}${caption([
        '一番下の行の、覆われていないカードを取る',
        `上の裏のカードは ${ng} まだ取れない`
    ])}`),

    // 取ったカードの使い方：建てる・捨てる・七不思議
    actions: () => row(`${face('baths', { note: '取った1枚' })}${arrow()}<div class="pic-acts">
        ${act('建てる', `${resourceIcon('stone')} を払う`)}
        ${act('捨てる', `${coinHtml(2)}＋黄の数`)}
        ${act('七不思議', '1つ建てる')}
    </div>`),

    // 買い物：1つにつき 2＋相手が茶・灰で生むその資源の数
    buy: () => row(`${face('baths', { note: '石が1つ要る' })}<div class="pic-stack"><span class="pic-who">相手の生産 ${resourceIcon('stone')}${resourceIcon('stone')}</span><span class="pic-note">2＋2 ＝ ${coinHtml(4)} で買う</span></div>${caption([
        '相手が多く生むほど高い',
        `相手が生まなければ ${coinHtml(2)}`
    ])}`),

    // 連鎖：右上の印を持っていれば無料
    chain: () => row(`${face('theater', { note: '建てた' })}${arrow()}${face('statue', { note: '同じ印で無料', opts: { chain: true } })}${caption([
        `${CARDS.theater.name}の印があれば`,
        `${CARDS.statue.name}は費用なし`
    ])}`),

    // 軍事：駒の位置・コインを失うマス・終わりの点
    military: () => row(`${track()}${caption([
        `盾1つで1マス。${MILITARY_TOKENS.map(t => `${t.at}マス目で相手は ${coinHtml(-t.coins, 'loss')}`).join('、')}`,
        `${MILITARY_WIN}マス目（相手の都）で勝ち。終わりの点は ${[1, 3, 6].map(p => vpHtml(militaryPoints(p))).join('・')}`
    ])}`, 'pic-col'),

    // 科学：同じ印2つで進歩トークン、違う印6種で勝ち
    science: () => row(`<div class="pic-sci">${scienceIcon('globe')}${scienceIcon('globe')}</div>${arrow()}${tokenHtml('philosophy')}${caption([
        '同じ印2つで、進歩トークンを1枚',
        '違う印6種で、その場で勝ち'
    ])}`)
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.innerHTML = SCENES[el.dataset.pic]?.() ?? '';
    });
}
