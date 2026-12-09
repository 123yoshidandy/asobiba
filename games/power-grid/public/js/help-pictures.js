/**
 * 遊び方の図：画面と同じ部品（発電所カード・資源のしるし・地図の都市と線と家）で、小さな場面を描く
 * help.js の文字列の中に ${pic('auction')} のように入れる（docs/help-pictures.md）
 *   場面：auction / resources / store / build / houses / bureau / plant
 * 地図の MapView は画面の大きさに合わせて動く部品なので、都市・線・費用・家は、同じクラス（map-svg の city・link・cost・house）で小さく描き直す
 */

import { PLANT, PRICES, PAYMENT, BUILD_COST, RESOURCE_NAMES, TYPE_NAMES } from './data.js';
import { plantHtml, resIcon, REGION_COLORS, PLAYER_COLORS } from './art.js';
import { buyPrice } from './rules.js';

const panel = (body, note = '', cls = '') => `<div class="pic-panel ${cls}">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const labeled = (body, note) => `<div class="pic-labeled">${body}<span class="pic-note">${note}</span></div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const NG = '<span class="pic-mark ng" aria-label="入らない">✕</span>';

// ---- 地図の部品（map-view.js の setMap・render と同じ形） ----
const R = 15;
const city = (x, y, region, name, seats = []) => `<g class="city" transform="translate(${x} ${y})"><circle r="${R}" fill="${REGION_COLORS[region]}"/><circle r="${R - 4.5}" class="inner"/>${name ? `<text y="${R + 11}" class="name">${name}</text>` : ''}</g>${houses(x, y, seats)}`;
// 家（map-view.js の render と同じ置き方：1軒目が上、2軒目・3軒目が右下・左下）
const houses = (px, py, seats) => seats.map((seat, i) => {
    const a = (-90 + i * 120) * Math.PI / 180;
    const x = px + Math.cos(a) * 5.2;
    const y = py + Math.sin(a) * 5.2;
    return `<path class="house" d="M${(x - 4.6).toFixed(1)} ${(y + 4).toFixed(1)}v-4.4l4.6-4 4.6 4v4.4z" fill="${PLAYER_COLORS[seat]}"/>`;
}).join('');
const link = (x1, y1, x2, y2, cost) => `<line class="link" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/><g class="cost" transform="translate(${(x1 + x2) / 2} ${(y1 + y2) / 2})"><circle r="8.5"/><text y="3.6">${cost}</text></g>`;
const mapSvg = (w, h, body) => `<svg class="map-svg pic-map" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">${body}</svg>`;

// 資源の市場の値段のマス（prices の値段ごとに、残っている数 left を置く。bought はこれから買う分）
function priceBoxes(type, prices, left, bought) {
    const all = PRICES[type];
    const firstLeft = all.length - left;              // 残っている中でいちばん安いものの位置
    return `<div class="pic-market">${prices.map(price => {
        const slots = all.map((p, i) => [p, i]).filter(([p]) => p === price).map(([, i]) => {
            if (i < firstLeft) return '<span class="pic-slot"></span>';
            const buy = i < firstLeft + bought;
            return `<span class="pic-slot${buy ? ' buy' : ''}">${resIcon(type, 16)}</span>`;
        }).join('');
        return `<div class="pic-price"><span class="pic-slots">${slots}</span><b>${price}</b></div>`;
    }).join('')}</div>`;
}

const SCENES = {
    // 発電所の競り：上の段（今の市場）から選ぶ。下の段はまだ選べない
    auction: () => `<div class="pic">${panel(`${labeled(`<span class="pic-row">${[3, 4, 5, 6].map((n, i) => plantHtml(n, { cls: i === 1 ? 'can sel' : 'can' })).join('')}</span>`, '上の段：競りにかけられる')}
        ${labeled(`<span class="pic-row">${[7, 8, 9, 10].map(n => plantHtml(n, { cls: 'future' })).join('')}</span>`, '下の段：まだ選べない')}`, '', 'pic-col')}${caption([
        `${PLANT[4].num}を選んだら、${PLANT[4].num}以上の値で競りの始まり`
    ])}</div>`,

    // 資源は安い方から売れる
    resources: () => {
        const type = 'coal';
        const left = 7;
        const k = 2;
        const prices = [...new Set(PRICES[type])].filter(p => p >= 5);
        const firstLeft = PRICES[type].length - left;
        const each = PRICES[type].slice(firstLeft, firstLeft + k);
        return `<div class="pic">${panel(priceBoxes(type, prices, left, k), `${RESOURCE_NAMES[type]}の市場（数字は値段）`)}${caption([
            `${resIcon(type, 16)}${RESOURCE_NAMES[type]}を${k}つ買うと`,
            `${each.join(' + ')} = <b>${buyPrice(type, left, k)}</b>（安い方から）`
        ])}</div>`;
    },

    // 発電所に入るのは、使う数の2倍まで
    store: () => {
        const plant = PLANT[15];
        const cap = plant.need * 2;
        return `<div class="pic">${panel(`${plantHtml(plant.num)}${arrow}<span class="pic-row pic-tight">${Array.from({ length: cap }, () => resIcon(plant.type, 18)).join('')}<span class="pic-ghost">${resIcon(plant.type, 18)}</span>${NG}</span>`)}${caption([
            `${TYPE_NAMES[plant.type]}を${plant.need}つ使う発電所`,
            `→ 入るのは${cap}つまで`
        ])}</div>`;
    },

    // 都市を建てる：線の費用＋建てる費用
    build: () => {
        const cost = 12;
        return `<div class="pic">${panel(mapSvg(220, 66, `${link(30, 26, 190, 26, cost)}${city(30, 26, 'green', '自分の都市', [0])}${city(190, 26, 'green', '建てる都市')}<circle class="pic-pick" cx="190" cy="26" r="${R + 3}"/>`))}${caption([
            `線の費用${cost} + 建てる費用${BUILD_COST[0]}`,
            `= <b>${cost + BUILD_COST[0]}</b>`,
            `最初の都市は${BUILD_COST[0]}だけ`
        ])}</div>`;
    },

    // 1つの都市に建てられる人数と費用（段階1・2・3）
    houses: () => `<div class="pic">${panel(BUILD_COST.map((price, i) => labeled(mapSvg(40, 40, city(20, 20, 'blue', '', Array.from({ length: i + 1 }, (_, s) => s))),
        `段階${i + 1}<br>${i + 1}人目 ${price}`)).join(''))}${caption([
        '段階が進むと、同じ都市に建てられる人が増える',
        '自分の家は1つの都市に1つ'
    ])}</div>`,

    // 官僚：燃料を使って送電し、都市の数で収入
    bureau: () => {
        const plants = [PLANT[15], PLANT[13]];
        const powered = plants.reduce((sum, p) => sum + p.cities, 0);
        const fuel = plants[0];
        return `<div class="pic">${panel(`${plantHtml(fuel.num, { stored: { [fuel.type]: fuel.need } })}${plantHtml(plants[1].num)}${arrow}${labeled(`<b class="pic-big">${powered}</b>`, '都市に送電')}${arrow}${labeled(`<b class="pic-big">${PAYMENT[powered]}</b>`, '収入')}`)}${caption([
            `${TYPE_NAMES[fuel.type]}${fuel.need}で${fuel.cities}都市・${TYPE_NAMES[plants[1].type]}で${plants[1].cities}都市`,
            `→ ${powered}都市なら <b>${PAYMENT[powered]}</b>（下の表）`
        ])}</div>`;
    },

    // 発電所の見方
    plant: () => {
        const p = PLANT[15];
        return `<div class="pic">${panel(`<span class="pic-big-plant">${plantHtml(p.num)}</span>`)}<div class="pic-cap pic-keys">
            <div><b>${p.num}</b>：番号（競りの最低の値）</div>
            <div>右上：送電できる都市の数（${p.cities}）</div>
            <div>下の帯：燃料と使う数（${TYPE_NAMES[p.type]}${p.need}）</div></div></div>
            <div class="pic">${panel(`${labeled(plantHtml(5), '両用')}${labeled(plantHtml(13), '風力')}${labeled(plantHtml(11), 'ウラン')}`)}${caption([
            '両用は石炭と石油のどちらでも',
            '風力は燃料なしで送電'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
