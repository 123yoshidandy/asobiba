/**
 * 遊び方の図：画面と同じ部品（ダイス・モンスターの顔・東京の枠・パワーカード）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：roll / count / attack / tokyo / yield / buy / win
 */

import { dieSvg, monsterSvg, icon } from './art.js';
import { CARD_BY_KEY, WIN_POINTS, MAX_HEALTH } from './cards.js';

// ダイス（kept：残す）
const die = (face, kept = false, size = 30) => `<span class="die-btn${kept ? ' kept' : ''}">${dieSvg(face, size)}</span>`;
const dice = (faces, kept = [], size = 30) => `<span class="pic-dice">${faces.map((f, i) => die(f, kept.includes(i), size)).join('')}</span>`;
const small = (faces) => `<span class="pic-dice">${faces.map(f => dieSvg(f, 22, 'inline')).join('')}</span>`;
const mon = (key, size = 30) => monsterSvg(key, size);
// main.js の renderTokyo の枠と同じクラス
const tokyo = (key, extra = '') => `<div class="tz-slot pic-tz"><span class="tz-label">東京</span>${mon(key)}${extra}</div>`;
// main.js の cardHtml と同じ形（main.js は読み込むと画面を作り始めるので、ここに写す。押せないように span にする）
const card = (key) => {
    const c = CARD_BY_KEY[key];
    return `<span class="pcard ${c.kind}">
        <span class="pc-head"><span class="pc-cost">${icon.energy}${c.cost}</span><span class="pc-kind">${c.kind === 'keep' ? '持続' : '使い捨て'}</span></span>
        <span class="pc-name">${c.name}</span>
        <span class="pc-text">${c.text}</span>
    </span>`;
};
const vp = (n) => `<b class="pic-num">${icon.vp}${n}</b>`;
const hp = (n) => `<b class="pic-num">${icon.hp}${n}</b>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const step = (note, body) => `<div class="pic-step"><span class="pic-note">${note}</span>${body}</div>`;

const SCENES = {
    // 手番：振る → 残す → 振り直す（2回まで）
    roll: () => `<div class="pic pic-stack">
        ${step('1回目', dice(['1', '1', 'claw', 'heart', '3', 'energy'], [0, 1]))}
        ${step('2回目', dice(['1', '1', '1', 'claw', '2', 'heart'], [0, 1, 2, 3]))}
        ${step('3回目', dice(['1', '1', '1', 'claw', 'claw', 'energy']))}
        ${caption(['「残す」以外を振り直す（2回まで）'])}</div>`,

    // 数字の数え方：3つでその数の勝利点、4つめからは1つにつき+1
    count: () => `<div class="pic pic-stack">
        <div class="pic-row">${small(['3', '3', '3'])}${arrow}${vp(3)}<span class="pic-note">3が3つ</span></div>
        <div class="pic-row">${small(['2', '2', '2', '2'])}${arrow}${vp('2+1')}<span class="pic-note">4つめは+1</span></div>
        <div class="pic-row pic-ng">${small(['1', '1', '3'])}${arrow}${vp(0)}<span class="pic-note">✕ 3つそろわない</span></div></div>`,

    // 攻撃：外からは東京へ、東京からは外の全員へ
    attack: () => `<div class="pic pic-stack">
        <div class="pic-row">${mon('gigazaur')}${small(['claw'])}${arrow}${tokyo('king')}<span class="pic-note">外から</span></div>
        <div class="pic-row">${tokyo('king', small(['claw']))}${arrow}${mon('gigazaur')}${mon('cyberKitty')}<span class="pic-note">東京から</span></div>
        ${caption(['外からは東京の1体に、東京からは外の全員に当たる', `${small(['claw'])} 1つにつき ${hp('−1')}`])}</div>`,

    // 東京：入ると +1、番の初めに +2。ハートで回復できない
    tokyo: () => `<div class="pic">${tokyo('king')}${caption([
        `入ったとき ${vp('+1')}`,
        `東京で番を始めると ${vp('+2')}`,
        `${small(['heart'])} で回復できない`
    ])}</div>`,

    // 明け渡す：攻撃したモンスターが東京に入る
    yield: () => `<div class="pic">${tokyo('king', hp('−2'))}${arrow}${tokyo('gigazaur')}${caption([
        '攻撃されたら、明け渡すか選ぶ',
        '明け渡すと、攻撃した方が入る'
    ])}</div>`,

    // カードを買う：エネルギーで買う。2エネルギーで3枚を流す
    buy: () => `<div class="pic pic-stack"><div class="pic-cards">${card('acidAttack')}${card('friendOfChildren')}${card('cornerStore')}</div>${caption([
        `${icon.energy}の数だけエネルギーを払って買う`,
        `${icon.energy}2で、場の3枚を流して入れ替え`,
        '上の線が青は「持続」、橙は「使い捨て」'
    ])}</div>`,

    // 勝ち負け
    win: () => `<div class="pic pic-stack">
        <div class="pic-row">${mon('king')}${vp(WIN_POINTS)}${arrow}<span>勝ち</span></div>
        <div class="pic-row"><span class="pic-out">${mon('gigazaur')}</span>${hp(0)}${arrow}<span>退場（体力は${MAX_HEALTH}から）</span></div></div>`
};

export const pic = (name) => SCENES[name]();
