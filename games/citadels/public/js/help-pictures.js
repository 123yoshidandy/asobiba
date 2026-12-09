/**
 * 遊び方の図：画面と同じ役割・地区のカード（characterCard・districtCard）と金で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は ui.js の renderHelp の文字列なので、pic(名前) が HTML の文字列を返し、その中に直接入れる
 *   場面：pick / action / build / income / assassin / warlord / score
 */

import { characterCard, districtCard, coinHtml, backCard } from './art.js';
import { CARD_TYPES, DISTRICTS, CHARACTERS, COLORS, STARTING_GOLD, districtPoints } from './cards.js';

// 札の番号は種類の最初の1枚でよい（絵と名前を出すだけ）
const idOf = (type) => CARD_TYPES.indexOf(type);
const dist = (type, extra = '') => districtCard(idOf(type), { cls: extra });
const chara = (c, extra = '') => characterCard(c, { cls: extra });
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const note = (text) => `<span class="pic-note">${text}</span>`;
const tagOk = (text) => `<span class="pic-mark ok">○ ${text}</span>`;
const tagNg = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const unit = (body, text) => `<div class="pic-unit">${body}${text ? note(text) : ''}</div>`;
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const line = (body) => `<div class="pic-line">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(l => `<div>${l}</div>`).join('')}</div>`;

// game.js の scoreOf と同じ点（5色そろい・最初に8地区・ほかに8地区）
const ALL_COLORS_BONUS = 3;
const FIRST_COMPLETE_BONUS = 4;

const SCENES = {
    // 役割を選ぶ：王冠の人から1枚ずつ。1枚は伏せて捨てる
    pick: () => row(`${unit(backCard('pic-back'), '伏せて捨てる')}${arrow}${unit(`<div class="pic-hand">${chara('assassin')}${chara('king')}${chara('merchant')}</div>`, '1枚ずつ選ぶ（残りは次の人へ）')}`),

    // 行動：2金を取るか、地区カードを2枚引いて1枚を残す
    action: () => row(`<div class="pic-stack">${line(`<b class="pic-lead">行動</b>${coinHtml(STARTING_GOLD, 'big')}${note(`${STARTING_GOLD}金を取る`)}`)}${line(`<b class="pic-lead">または</b><div class="pic-hand">${dist('castle')}${dist('tavern')}</div>${arrow}${dist('castle', 'pic-keep')}${note('2枚から1枚')}`)}</div>`),

    // 建てる：費用を払って1つ。同じ名前は建てられない
    build: () => {
        const cost = DISTRICTS.castle.cost;
        return row(`<div class="pic-stack">${line(`${dist('castle')}${arrow}${coinHtml(`−${cost}`, 'big')}${arrow}${unit(dist('castle'), '都市')}${tagOk('建てた')}`)}${line(`${dist('castle')}<span class="pic-arrow ng" aria-hidden="true">✕</span>${unit(dist('castle'), '都市に同じ名前')}${tagNg('建てられない')}`)}</div>`);
    },

    // 収入：役割の色の地区1つにつき1金（王様は黄）
    income: () => {
        const yellow = ['manor', 'castle'];
        const n = yellow.length;
        return row(`${unit(chara('king'), '王様')}${arrow}<div class="pic-hand">${dist('manor', 'pic-hit')}${dist('castle', 'pic-hit')}${dist('tavern')}</div>${caption([`${COLORS.yellow.name}（黄）の地区は${n}つ`, `${coinHtml(n)} ${n}金`])}`);
    },

    // 暗殺者：役割を1つ指名して殺す
    assassin: () => row(`${unit(chara('assassin'), '指名する')}${arrow}${unit(chara('merchant', 'pic-dead'), '手番なし')}${caption([`「${CHARACTERS.merchant.name}」を殺す`, tagNg('その巡は手番がない')])}`),

    // 将軍：費用より1少ない金で壊す。完成した都市と天守は壊せない
    warlord: () => {
        const cost = DISTRICTS.castle.cost;
        return row(`<div class="pic-stack">${line(`${unit(chara('warlord'), '将軍')}${coinHtml(`−${cost - 1}`, 'big')}${arrow}${unit(dist('castle', 'pic-dead'), '壊す')}${tagOk(`費用${cost}の地区`)}`)}${line(`${unit(dist('keep'), '天守')}${tagNg('壊せない')}`)}</div>`);
    },

    // 得点：費用の合計＋5色そろい＋最初に8地区
    score: () => {
        const types = ['manor', 'church', 'market', 'battlefield', 'laboratory', 'tavern', 'temple', 'docks'];
        const sum = types.reduce((s, t) => s + districtPoints(t), 0);
        return row(`<div class="pic-hand">${types.map(t => dist(t, 'mini')).join('')}</div>${note(`8地区（黄・青・緑・赤・紫がそろう）`)}${caption([
            `費用の合計 <b>${sum}</b>`,
            `＋ 5色そろい <b>${ALL_COLORS_BONUS}</b>`,
            `＋ 最初に8地区 <b>${FIRST_COMPLETE_BONUS}</b>`,
            `＝ <b>${sum + ALL_COLORS_BONUS + FIRST_COMPLETE_BONUS}点</b>`
        ])}`, 'pic-wrap');
    }
};

export const pic = (name) => SCENES[name]();
