/**
 * 遊び方の図：画面と同じ部品（相手の席・プレイカード・ポケモンの絵・役割の印・おてんきマーク）で、小さな場面を描く（docs/help-pictures.md）
 * 席とカードは main.js の renderRivals・cardButton と同じクラス（rival・rv-head・rv-mon・card・card-weather）で組み立てる
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、helpMarkup の中に直接入れる
 * 絵柄は #sprites の symbol を use で使う（helpMarkup と同じく、ページに sprites が入ったあとに描く）
 *   場面：roles / turn / attack / rescue / weather
 */

import { icon, weatherMark, cardArt, monArt } from './art.js';
import { CARDS, POKEMON, ROLES, WEATHERS, STATUSES, HAND_LIMIT, DRAW_PER_TURN, POTION_HEAL } from './data.js';

// main.js の roleIcon と同じ（role が null なら ？）
const roleIcon = (role) => (role
    ? `<span class="role-badge r-${role}">${icon(role)}</span>`
    : `<span class="role-badge r-unknown">${icon('unknown')}</span>`);
// main.js の cardButton と同じ形のカード（押せないよう span にする）
const card = (key, weather = 'sun', cls = '') => `<span class="card k-${CARDS[key].kind} ${cls}"><span class="card-weather">${weatherMark(weather)}</span>${cardArt(key)}<span class="card-name">${CARDS[key].name}</span></span>`;
// main.js の renderRivals と同じ形の席
const seat = (name, role, mon, hp, max, cls = '') => `<span class="rival pic-seat ${cls}">
    <span class="rv-head">${roleIcon(role)}<span class="rv-name">${name}</span>${mon ? `<span class="rv-hp">${hp}<small>/${max}</small></span>` : ''}</span>
    ${mon ? `<span class="rv-mon">${monArt(mon, 'mon-art small')}<span class="rv-mon-name">${POKEMON[mon].name}</span></span>` : ''}
</span>`;

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const note = (text) => `<span class="pic-note">${text}</span>`;
const step = (body, text) => `<span class="pic-step">${body}${note(text)}</span>`;

const ATTACKER = 'gyarados';
const TARGET = 'snorlax';

const SCENES = {
    // 役割：ジムリーダーだけ公開。ほかは ？
    roles: () => row(`<div class="pic-seats">
        ${seat('ハル', 'leader', null)}${seat('ミナ', null, null)}${seat('ソラ', null, null)}
    </div>${caption([
        `${roleIcon('leader')} ${ROLES.leader.name}だけ、はじめから公開`,
        `${roleIcon(null)} ほかの人の役割は分からない。退場すると公開`
    ])}`, 'pic-stack'),

    // 手番：2枚引く → 使う → 手札を減らす
    turn: () => row(`<div class="pic-flow">
        ${step(`<span class="pic-deck">${icon('deck')}</span>`, `${DRAW_PER_TURN}枚引く`)}${arrow}
        ${step(`<span class="pic-hand">${card('kurae', 'sun')}${card('potion', 'rain')}</span>`, '好きなだけ使う')}${arrow}
        ${step(`<span class="pic-deck">${icon('hand')}${HAND_LIMIT}</span>`, `${HAND_LIMIT}枚まで`)}
    </div>${caption([`「${CARDS.kurae.name}」は番に1回だけ`])}`, 'pic-stack'),

    // 攻撃：くらえ！ でわざのダメージ。よけて！ でよけられる
    attack: () => {
        const a = POKEMON[ATTACKER];
        const t = POKEMON[TARGET];
        const dmg = a.move.damage;
        return row(`<div class="pic-line">${monArt(ATTACKER, 'mon-art')}${card('kurae')}${arrow}${seat('ミナ', null, TARGET, t.hp - dmg, t.hp, 'pic-hit')}</div>
            <div class="pic-line pic-dodge">${card('yokete', 'snow')}<span>相手が「${CARDS.yokete.name}」を出せば、よけられる</span></div>${caption([
            `${a.name}のわざ「${a.move.name}」${arrow} <b>${dmg}ダメージ</b>（HP ${t.hp} ${arrow} ${t.hp - dmg}）`
        ])}`, 'pic-stack');
    },

    // HP 0：キズぐすりで助けられる。誰も助けなければひんし
    rescue: () => {
        const t = POKEMON[TARGET];
        return row(`<div class="pic-line">${seat('ミナ', null, TARGET, 0, t.hp, 'pic-zero')}${arrow}${card('potion', 'rain')}${arrow}<span class="rv-hp">${POTION_HEAL}<small>/${t.hp}</small></span></div>${caption([
            `HP 0 になったら、持ち主から順に「${CARDS.potion.name}」（HP +${POTION_HEAL}）で助けられる`,
            `誰も助けなければ<b>ひんし</b>。全員ひんしで退場し、${roleIcon('rocket')} 役割を公開`
        ])}`, 'pic-stack');
    },

    // おてんきチェック：山札の上をめくり、左上のマークで決まる
    weather: () => row(`<div class="pic-line">${card('nugget', 'rain', 'pic-mark-wx')}<span class="pic-wxs">${Object.keys(WEATHERS).map(k => `<span class="pic-wx">${weatherMark(k, 'help-icon')}${note(WEATHERS[k].name)}</span>`).join('')}</span></div>${caption([
        '山札の上を1枚めくり、<b>左上のマーク</b>を見る',
        `例：${STATUSES.paralysis.name}のとき、${WEATHERS.rain.name}か${WEATHERS.snow.name}なら「${CARDS.kurae.name}」を使えない`
    ])}`, 'pic-stack')
};

export const pic = (name) => SCENES[name]();
