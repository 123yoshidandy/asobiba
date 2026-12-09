/**
 * 遊び方の図：画面と同じグローバル・パラメータの棒（main.js の renderParams）、資源の箱（renderMine）、カード（cardHtml）と、
 * 本物の地図（boardSvg）を viewBox で切り取ったもので、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：params / production / pay / convert / place / score
 */

import { boardSvg, hexCenter, RES_SHORT, RES_COLORS, PLAYER_COLORS, tagsText, TYPE_NAMES } from './art.js';
import { cardOf } from './cards.js';
import { TEMPERATURE, OXYGEN, OCEANS, STARTING_TR, PLANTS_FOR_GREENERY, HEAT_FOR_TEMPERATURE } from './data.js';

const STEEL_VALUE = 2; // game.js：建物タグは鋼鉄1つ＝2 M€
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const note = (text) => `<span class="pic-note">${text}</span>`;

// main.js の renderParams と同じ形の棒
const bar = (label, value, unit, now, min, max, extra = '') => `<div class="param ${extra}"><span class="pl">${label}</span><b>${value}${unit}</b><i style="--w:${((now - min) / (max - min) * 100).toFixed(0)}%"></i></div>`;
// main.js の renderMine と同じ形の資源の箱
const res = (r, n, prod, extra = '') => `<div class="res ${extra}" style="--c:${RES_COLORS[r]}"><span class="rn">${RES_SHORT[r]}</span><b>${n}</b>${prod === null ? '' : `<small>+${prod}</small>`}</div>`;
// main.js の cardHtml の頭の2行と同じ形（効果の行は省く）
const card = (key) => {
    const c = cardOf(key);
    return `<div class="card t-${c.type} pic-tm-card"><div class="card-head"><span class="cost">${c.cost}</span><b>${c.name}</b><span class="ctype">${TYPE_NAMES[c.type] ?? ''}</span></div><div class="card-tags">${tagsText(c.tags)}</div></div>`;
};

// 本物の地図を描き、ids のマスのまわりだけを切り取る。関係のないマスの印の文字は消す
const R = 20;
function mapCut(tiles, ids, marks = {}, scale = 1.3) {
    const at = ids.map(hexCenter);
    const x0 = Math.min(...at.map(p => p.cx)) - R, x1 = Math.max(...at.map(p => p.cx)) + R;
    const y0 = Math.min(...at.map(p => p.cy)) - R, y1 = Math.max(...at.map(p => p.cy)) + R;
    const keep = new Set(ids.map(id => { const p = hexCenter(id); return `${p.cx},${p.cy}`; }));
    const overlay = Object.entries(marks).map(([id, m]) => {
        const p = hexCenter(id);
        return `<g class="pic-hexmark ${m.cls}"><circle cx="${p.cx}" cy="${p.cy}" r="9"/><text x="${p.cx}" y="${p.cy + 4}">${m.text}</text></g>`;
    }).join('');
    let svg = boardSvg({ tiles }, []).replace(' id="board-layer"', '').replace(' aria-label="タルシスの地図"', ' aria-hidden="true"');
    // 切り取りの外や関係のないマスの印（鋼・植 など）を消す（縁で半分に切れないように）
    svg = svg.replace(/<text x="([\d.]+)" y="([\d.]+)" class="bonus[^"]*">[^<]*<\/text>/g, (all, x, y) => {
        const hit = [...keep].some(k => { const [cx, cy] = k.split(',').map(Number); return Math.abs(cx - x) < 1 && Math.abs(cy - Number(y) + 4) < 12; });
        return hit && !all.includes('bonus small') ? all : '';
    });
    const w = x1 - x0, h = y1 - y0;
    return svg.replace(/viewBox="[^"]*"/, `viewBox="${x0.toFixed(1)} ${y0.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" width="${Math.round(w * scale)}" height="${Math.round(h * scale)}"`)
        .replace('</svg>', `${overlay}</svg>`)
        .replace('class="board-svg"', 'class="board-svg pic-map"');
}
const ME = 0, OTHER = 1;
const tile = (type, owner = ME) => ({ type, owner: type === 'ocean' ? null : owner });

const SCENES = {
    // 目的：3つのパラメータを上げると TR+1
    params: () => row(`<div class="params pic-params">${bar('温度', TEMPERATURE.min, '℃', TEMPERATURE.min, TEMPERATURE.min, TEMPERATURE.max)}${bar('酸素', 0, '%', 0, 0, OXYGEN.max)}${bar('海洋', 0, `/${OCEANS.max}`, 0, 0, OCEANS.max)}</div>${arrow}<div class="params pic-params">${bar('温度', TEMPERATURE.min + TEMPERATURE.step, '℃', TEMPERATURE.min + TEMPERATURE.step, TEMPERATURE.min, TEMPERATURE.max, 'pic-up')}<div class="param tr pic-up"><span class="pl">TR</span><b>${STARTING_TR + 1}</b></div></div>${caption([
        `温度は1段階 ${TEMPERATURE.step}℃`,
        '1段階上げるごとに TR +1'
    ])}`),

    // 生産：電力は熱に、M€ は生産＋TR
    production: () => row(`<div class="pic-stack">${note('生産の前')}<div class="pic-res">${res('mc', 10, 3)}${res('energy', 3, 1)}${res('heat', 2, 0)}</div></div>${arrow}<div class="pic-stack">${note('生産のあと')}<div class="pic-res">${res('mc', 10 + 3 + STARTING_TR, 3, 'pic-up')}${res('energy', 1, 1, 'pic-up')}${res('heat', 2 + 3, 0, 'pic-up')}</div></div>${caption([
        `M€：10 ＋ 生産3 ＋ TR${STARTING_TR}`,
        '電力3 は熱へ移り、電力は生産の1'
    ])}`),

    // カードを出す：建物タグは鋼鉄で払える
    pay: () => {
        const c = cardOf('deepWellHeating');
        const steel = 3;
        return row(`${card('deepWellHeating')}<div class="pic-pay">${res('steel', steel, null)}<span class="pic-op">＋</span>${res('mc', c.cost - steel * STEEL_VALUE, null)}</div>${caption([
            `建物タグ：鋼鉄1つ＝${STEEL_VALUE} M€`,
            `${steel}×${STEEL_VALUE} ＋ ${c.cost - steel * STEEL_VALUE} ＝ ${c.cost} M€`
        ])}`);
    },

    // 植物8で緑地、熱8で温度
    convert: () => row(`<div class="pic-conv">${res('plants', PLANTS_FOR_GREENERY, null)}${arrow}${mapCut({ '6-3': tile('greenery') }, ['6-3'], {}, 1.1)}${note('緑地（酸素＋1%）')}</div><div class="pic-conv">${res('heat', HEAT_FOR_TEMPERATURE, null)}${arrow}<div class="params pic-params one">${bar('温度', TEMPERATURE.min + TEMPERATURE.step, '℃', TEMPERATURE.min + TEMPERATURE.step, TEMPERATURE.min, TEMPERATURE.max, 'pic-up')}</div>${note('TR ＋1')}</div>`, 'pic-col'),

    // タイルを置く：海洋は海洋のマス、都市は都市の隣に置けない、隣の海洋で 2 M€
    place: () => row(`${mapCut(
        { '6-3': tile('city', OTHER), '5-5': tile('ocean') },
        ['5-4', '5-5', '5-6', '6-3', '6-4', '6-5', '7-3', '7-4'],
        { '6-4': { text: '✕', cls: 'ng' }, '6-5': { text: '○', cls: 'ok' } }
    )}${caption([
        '都市の隣 ✕ には都市を置けない',
        '○ に置くと、隣の海洋で ＋2 M€',
        '青いマスは海洋だけ'
    ])}`),

    // 得点：緑地1枚1点、都市は隣の緑地1枚につき1点
    score: () => row(`${mapCut(
        { '6-2': tile('city'), '6-1': tile('greenery'), '5-2': tile('greenery'), '7-2': tile('greenery') },
        ['5-2', '5-3', '6-1', '6-2', '6-3', '7-1', '7-2']
    )}${caption([
        `<span class="pic-dot" style="--c:${PLAYER_COLORS[ME]}"></span>の丸が自分のタイル`,
        '緑地3枚 → 3点',
        '都市の隣の緑地3枚 → ＋3点'
    ])}`)
};

export const pic = (name) => SCENES[name]();
