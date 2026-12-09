/**
 * 遊び方の図：画面と同じカード（ui/card-view.js の cardFace・cardBack・pokemonTile）で、小さな場面を描く（docs/help-pictures.md）
 * index.html の [data-pic] の中に描く
 *   場面：prize / setup / energy / evolve / trainers / conditions
 */

import { cardFace, cardBack, pokemonTile } from './ui/card-view.js';
import { getCard } from './card-data.js';
import Game, { PRIZE_COUNT, BENCH_SIZE, CONDITION_NAMES } from './game.js';

const HITOKAGE = 'M2-011';       // ヒトカゲ（たね）
const LIZARDO = 'M-P-045';       // リザード（ヒトカゲから進化）
const PIKACHU_EX = 'MC-764';     // ピカチュウex（たね・ex）
const PIKACHU = 'MC-225';        // ピカチュウ（たね）
const FIRE = 'basic-fire-energy';
const CANDY = 'SV-P-159';        // ふしぎなアメ（グッズ）
const IONO = 'SV-P-161';         // ナンジャモ（サポート）

// 場のポケモン（game-view の pokemon と同じ形）
const mon = (id, { damage = 0, energies = [], conditions = [] } = {}) =>
    ({ id: `pic-${id}`, top: id, hp: getCard(id).hp, damage, energies, conditions, effects: [] });
// きぜつで取られるサイドの枚数（game.js の prizeValue）
const prizes = id => Game.prototype.prizeValue(getCard(id));

const slot = (pokemon, cls = '') => `<div class="pic-slot ${cls}">${pokemonTile(pokemon)}</div>`;
const empty = '<div class="pic-slot pic-empty"></div>';
const card = (id, note = '', cls = '') => `<div class="pic-card ${cls}">${cardFace(id)}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const backs = (n, cls = '') => `<span class="pic-backs ${cls}">${Array.from({ length: n }, () => cardBack()).join('')}</span>`;
const panel = (body, cls = '') => `<div class="pic-panel${cls ? ` ${cls}` : ''}">${body}</div>`;
const labeled = (body, note) => `<div class="pic-labeled">${body}<span class="pic-note">${note}</span></div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = rows => `<div class="pic-cap">${rows.map(r => `<div>${r}</div>`).join('')}</div>`;
const NG = '<span class="pic-mark ng">✕</span>';

const SCENES = {
    // 目的：きぜつさせるとサイドを取る。ex は2枚
    prize: () => `<div class="pic">${panel(`${labeled(slot(mon(PIKACHU_EX, { damage: getCard(PIKACHU_EX).hp }), 'pic-ko'), 'きぜつ')}${arrow}${labeled(backs(prizes(PIKACHU_EX)), `サイド ${prizes(PIKACHU_EX)}枚`)}`)}${caption([
        `ふつうは ${prizes(PIKACHU)}枚、ex は <b>${prizes(PIKACHU_EX)}枚</b>`,
        `サイドを ${PRIZE_COUNT}枚取れば勝ち`
    ])}</div>`,

    // 準備：バトル場に1匹、ベンチに5匹まで、サイド6枚
    setup: () => `<div class="pic pic-stack">${panel(`
        <div class="pic-row">${labeled(slot(mon(HITOKAGE), 'pic-active'), 'バトル場')}${labeled(backs(PRIZE_COUNT, 'pic-prizes'), `サイド ${PRIZE_COUNT}枚`)}</div>
        ${labeled(`<div class="pic-bench">${slot(mon(PIKACHU), 'pic-small')}${Array.from({ length: BENCH_SIZE - 1 }, () => empty).join('')}</div>`, `ベンチ（${BENCH_SIZE}匹まで）`)}`, 'pic-col')}
    </div>`,

    // エネルギーは1回の番に1回つける
    energy: () => `<div class="pic">${panel(`${card(FIRE, '手札')}${arrow}${labeled(slot(mon(HITOKAGE, { energies: [FIRE] })), 'つけた')}`)}${caption([
        'エネルギーは番に1回',
        'ワザに足りないポケモンに先につける'
    ])}</div>`,

    // 進化：たねの上に重ねる
    evolve: () => `<div class="pic">${panel(`${labeled(slot(mon(HITOKAGE)), 'たね')}${arrow}${labeled(slot(mon(LIZARDO)), '1進化')}`)}${caption([
        'たねの上に進化のカードを重ねる',
        `${NG} 最初の番と、出したばかりのポケモンは進化できない`
    ])}</div>`,

    // トレーナーズ：グッズは何枚でも、サポートは1回
    trainers: () => `<div class="pic">${panel(`${card(CANDY, '何枚でも')}${card(CANDY, '')}<span class="pic-gap"></span>${card(IONO, '番に1回', 'pic-once')}`)}${caption([
        'グッズ・どうぐは何枚でも',
        'サポート・スタジアムは番に1回'
    ])}</div>`,

    // 特殊状態：場のポケモンに札が付く
    conditions: () => `<div class="pic">${panel(`${slot(mon(PIKACHU, { damage: 30, conditions: ['poisoned'] }))}${slot(mon(HITOKAGE, { conditions: ['asleep'] }))}`)}${caption([
        `${CONDITION_NAMES.poisoned}・${CONDITION_NAMES.burned}：番の終わりにダメージ`,
        'ベンチに下がるか進化すると治る'
    ])}</div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
