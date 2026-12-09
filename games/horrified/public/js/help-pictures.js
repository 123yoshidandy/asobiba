/**
 * 遊び方の図：画面と同じ部品（村の地図・英雄・怪物・村人・アイテム）で、小さな場面を描く（docs/help-pictures.md）
 * 地図は本物の mapSvg を作ったビューで描き、viewBox で一部だけを切り取る
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：move / pickup / advance / defeat / attack / end
 */

import { mapSvg } from './map.js';
import { LOCATIONS, loc, ITEMS, MONSTER, MONSTERS, VILLAGERS, COLOR_NAMES, DIE_FACES, TERROR_MAX, MONSTER_CARDS } from './data.js';

// 地図の一部。box：切り取る範囲 "x y w h"。heroes：[地点, 英雄]。monsters：[地点, 怪物, 目的の印を出すか]。villagers：{村人の番号: 地点}。items：{地点: [アイテム]}
function map(box, { heroes = [], monsters = [], villagers = {}, items = {}, targets = [], width, extra = '' } = {}) {
    const view = {
        phase: 'heroes',
        current: 0,
        players: heroes.map(([at, hero], id) => ({ id, loc: loc(at), hero })),
        monsters: monsters.map(([at, key, showTask]) => ({ key, loc: loc(at), defeated: false, done: !showTask, task: [true, true, true, true] })),
        villagers: VILLAGERS.map((_, k) => (villagers[k] === undefined ? null : loc(villagers[k]))),
        board: LOCATIONS.map(l => items[l.name] ?? [])
    };
    const [x, y, w, h] = box.split(' ').map(Number);
    const keep = new Set(LOCATIONS.filter(l => l.x > x && l.x < x + w && l.y > y && l.y < y + h).map(l => l.name));
    return mapSvg(view, { targets: targets.map(loc) })
        // 切り取りの外の地点の名前を消す（縁で半分に切れないように）
        .replace(/<text class="m-label"[^>]*>([^<]*)<\/text>/g, (text, name) => keep.has(name) ? text : '')
        // 切り取りの外にいる怪物は描かない（目的の印だけを見せるとき）
        .replace(/<g class="mslot" data-mon="(\d+)">.*?<\/text><\/g><\/g>/g, (g, i) => keep.has(LOCATIONS[view.monsters[i].loc].name) ? g : '')
        .replace('viewBox="-4 -8 368 316"', `viewBox="${box}" style="width:${width}px"`)
        .replace('class="map-svg"', 'class="map-svg pic-map"')
        .replace('role="img" aria-label="村の地図"', 'aria-hidden="true"')
        .replace('</svg>', `${extra}</svg>`);
}

// 色と強さで選ぶアイテム
const item = (color, strength) => ITEMS.find(it => it.color === color && it.strength === strength).id;
// ui.js の itemChip と同じ形
const chip = (id) => `<span class="item ${ITEMS[id].color}"><b>${ITEMS[id].strength}</b><small>${ITEMS[id].name}</small></span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const plus = (ids) => ids.map(chip).join('<span class="pic-op">＋</span>');
const sum = (ids) => ids.reduce((a, id) => a + ITEMS[id].strength, 0);

const SCENES = {
    // 移動：となりの地点へ。同じ地点の村人を連れて行ける。家まで送ると特典
    move: () => {
        const smith = VILLAGERS.findIndex(v => LOCATIONS[v.home].name === '商店');
        return row(`${map('66 148 228 72', {
            heroes: [['広場', 'mayor']],
            villagers: { [smith]: '広場' },
            targets: ['商店', '博物館'],
            width: 290
        })}${caption([
            '<b>移動</b>：となりの地点へ（光る地点）。同じ地点の村人を連れて行ける',
            `${VILLAGERS[smith].name}を家（商店）へ送り届けると、特典を1枚もらう`
        ])}`, 'pic-stack');
    },

    // 拾う：その地点のアイテムを全部持つ
    pickup: () => {
        const got = [item('red', 3), item('blue', 5), item('yellow', 2)];
        return row(`${map('74 146 64 74', { heroes: [['商店', 'courier']], items: { 商店: got }, width: 84 })}${caption([
            `<b>拾う</b> ${arrow}`,
            `<span class="pic-items">${got.map(chip).join('')}</span>`,
            '数字が強さ。赤・青・黄の3色'
        ])}`);
    },

    // 前進：怪物の目的を、決まった色の強さの合計で進める（狼男：研究所で青の合計6以上）
    advance: () => {
        const wolf = MONSTER.werewolf;
        const use = [item('blue', 2), item('blue', 4)];
        return row(`${map('-4 228 86 68', { heroes: [['研究所', 'archaeologist']], monsters: [['野営地', 'werewolf', true]], width: 100 })}${caption([
            `${wolf.name}の目的：${LOCATIONS[wolf.at].name}（◆の印）で${COLOR_NAMES[wolf.need.color]}の合計${wolf.need.total}以上`,
            `${plus(use)} ＝ <b>${sum(use)}</b> ${arrow} 治療薬`
        ])}`);
    },

    // 退治：目的を果たした怪物のいる地点で、決まった色の合計
    defeat: () => {
        const wolf = MONSTER.werewolf;
        const use = [item('red', 5), item('red', 4)];
        return row(`${map('70 -8 80 72', { heroes: [['野営地', 'mayor']], monsters: [['野営地', 'werewolf']], width: 100 })}${caption([
            `<b>退治</b>：${wolf.name}のいる地点で、${COLOR_NAMES[wolf.defeat.color]}の合計${wolf.defeat.total}以上`,
            `${plus(use)} ＝ <b>${sum(use)}</b>`
        ])}`);
    },

    // 怪物の番：いちばん近い人へ近づき、同じ地点なら襲う。ダイスの命中・力
    attack: () => {
        const from = LOCATIONS[loc('塔')];
        const to = LOCATIONS[loc('地下牢')];
        const path = `<path class="pic-path" d="M${from.x + 22} ${from.y - 6}L${to.x - 22} ${to.y - 6}"/><path class="pic-head" d="M${to.x - 22} ${to.y - 6}l-7 -5v10z"/>`;
        const faces = DIE_FACES.map(f => `<span class="pic-die ${f}">${{ hit: '命中', power: '力', blank: '' }[f]}</span>`).join('');
        return row(`${map('142 -8 140 78', { monsters: [['塔', 'golem']], villagers: { 0: '地下牢' }, width: 190, extra: path })}${caption([
            '怪物がいちばん近い人へ近づき、同じ地点なら襲う',
            `ダイスの目 <span class="pic-dice">${faces}</span>`,
            '命中1つごとに、英雄はアイテム1つを捨てて防ぐ。防げなければ病院へ、恐怖+1'
        ])}`, 'pic-stack');
    },

    // 勝ちと負け
    end: () => row(`<div class="pic-terror">${Array.from({ length: TERROR_MAX + 1 }, (_, i) => `<span class="${i === TERROR_MAX ? 'lose' : ''}">${i}</span>`).join('')}</div>${caption([
        `<b>勝ち</b>：怪物（${MONSTERS.slice(0, 3).map(m => m.name).join('・')}など）をすべて退治`,
        `<b>負け</b>：恐怖が<b>${TERROR_MAX}</b>に届く・怪物カード（${MONSTER_CARDS.length}枚）が尽きる`
    ])}`, 'pic-stack')
};

export const pic = (name) => SCENES[name]();
