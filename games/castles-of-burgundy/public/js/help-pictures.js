/**
 * 遊び方の図：盤面と同じ部品（公国の盤・六角形のタイル・ダイス・商品・労働者）で、小さな場面を描く
 * ui.js の renderHelp が作る遊び方の文字列の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：estate / take / place / sell / workers / animal / region
 * 公国の盤は ui.js の estateSvg を偽の公国で描き、viewBox で一部を切り取る
 * （ui.js とは互いに読み込み合うが、どちらも呼ぶのは画面を作ったあとなので問題ない）
 */

import { estateSvg } from './ui.js';
import { hexHtml, dieSvg, goodsHtml, resIcon } from './art.js';
import { CELLS, START_CELL, REGIONS, TILES, KINDS, GOODS, REGION_POINTS, PHASE_BONUS, PHASES, SELL_POINTS, STORAGE } from './data.js';
import { animalPoints } from './rules.js';

// タイルを探す
const find = (pred) => TILES.find(t => !t.black && pred(t)).id;
const CASTLE = find(t => t.kind === 'castle');
const SHIP = find(t => t.kind === 'ship');
const sheep = (count) => find(t => t.animal === 'sheep' && t.count === count);

// ui.js の R・cellCenter と同じ（公国の盤のマスの中心）
const R = 30;
const cellCenter = (c) => [Math.sqrt(3) * R * (c.q + c.r / 2), 1.5 * R * c.r];

// 公国の盤の一部。estate：{ マス: タイル }、cells：見せるマス（この範囲で切り取る）、targets：光らせるマス
function estate(placed, cells, { targets = [], scale = 0.8 } = {}) {
    const player = { estate: CELLS.map(c => placed[c.id] ?? null) };
    const points = cells.map(id => cellCenter(CELLS[id]));
    const w = Math.sqrt(3) * R / 2;
    const x0 = Math.min(...points.map(p => p[0])) - w - 2, x1 = Math.max(...points.map(p => p[0])) + w + 2;
    const y0 = Math.min(...points.map(p => p[1])) - R - 2, y1 = Math.max(...points.map(p => p[1])) + R + 2;
    const width = x1 - x0, height = y1 - y0;
    return estateSvg(player, { targets: new Map(targets.map(id => [id, 0])) })
        .replace(/<svg class="estate-svg" viewBox="[^"]*"/, `<svg class="estate-svg pic-estate" aria-hidden="true" width="${Math.round(width * scale)}" height="${Math.round(height * scale)}" viewBox="${x0.toFixed(1)} ${y0.toFixed(1)} ${width.toFixed(1)} ${height.toFixed(1)}"`);
}

const die = (value, cls = '') => `<span class="pic-die ${cls}">${dieSvg(value)}</span>`;
const panel = (body, note = '') => {
    const board = `<div class="pic-panel">${body}</div>`;
    return note ? `<div class="pic-labeled">${board}<span class="pic-note">${note}</span></div>` : board;
};
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const kind = (k) => `<span class="kind-chip" style="--c:${KINDS[k].hex}"></span>${KINDS[k].name}`;

const SCENES = {
    // 公国：マスの色は置けるタイルの種類、数は要るダイスの目
    estate: () => `<div class="pic">${panel(estate({ [START_CELL]: CASTLE }, [START_CELL, ...CELLS[START_CELL].neighbors]), '最初の城と、そのとなり')}
        ${caption(['色：置けるタイルの種類', '数：置くときに要るダイスの目', `${kind('ship')}の 2 なら、目 2 で船を置く`])}</div>`,

    // 取る：目と同じ番号の区域から1枚、保管場所へ
    take: () => {
        const depot = `<div class="pic-depot">${die(3)}<span class="pic-hexes">${hexHtml(SHIP, { cls: 'pic-picked' })}${hexHtml(sheep(2))}</span></div>`;
        const storage = `<span class="pic-hexes">${hexHtml(SHIP)}${'<div class="hex slot store-slot"></div>'.repeat(STORAGE - 1)}</span>`;
        return `<div class="pic">${panel(`${die(3, 'pic-used')}${arrow}${depot}`, '区域3')}${arrow}${panel(storage, `保管場所（${STORAGE}マス）`)}</div>`;
    },

    // 置く：色が同じで、目と同じ数のマス。置いたタイルのとなりだけ
    place: () => {
        const ship = CELLS.find(c => c.kind === 'ship' && CELLS[START_CELL].neighbors.includes(c.id));
        return `<div class="pic">${panel(`${die(ship.die, 'pic-used')}${hexHtml(SHIP)}`, '目と船')}${arrow}${panel(estate({ [START_CELL]: CASTLE }, [START_CELL, ...CELLS[START_CELL].neighbors], { targets: [ship.id] }))}
            ${caption([`城のとなりの、${kind('ship')}の ${ship.die} のマスに置ける`, '色か数が違うマスには置けない'])}</div>`;
    },

    // 売る：目と同じ色の商品をすべて
    sell: () => `<div class="pic">${panel(`${die(5, 'pic-used')}${arrow}${goodsHtml(5, 3)}`, GOODS[5].name)}
        ${caption([`2人なら 3枚 × ${SELL_POINTS[2]} = <b>${3 * SELL_POINTS[2]}点</b>`, `（3人は1枚${SELL_POINTS[3]}点、4人は${SELL_POINTS[4]}点）`, `ほかに ${resIcon('silver')}銀貨1枚`])}</div>`,

    // 労働者：目を1つ上げ下げ。6と1はつながる
    workers: () => `<div class="pic pic-stack">
        <div class="pic-line">${panel(`${die(2)}${arrow}${die(3)}`)}<span>${resIcon('worker')}労働者1つで、目を1つ上げ下げ</span></div>
        <div class="pic-line">${panel(`${die(6)}${arrow}${die(1)}`)}<span>6 と 1 はつながる</span></div></div>`,

    // 家畜：同じ牧草地の同じ家畜も、もう一度数える
    animal: () => {
        const region = REGIONS.find(r => r.kind === 'animal' && r.cells.length >= 3);
        const [a, b] = region.cells.filter(c => CELLS[c].neighbors.some(n => region.cells.includes(n))).slice(0, 2);
        const placed = { [a]: sheep(2), [b]: sheep(3) };
        const points = animalPoints({ estate: CELLS.map(c => placed[c.id] ?? null) }, sheep(3), b);
        return `<div class="pic">${panel(estate(placed, region.cells))}
            ${caption(['羊3を、羊2と同じ牧草地に置くと', `3 + 2 = <b>${points}点</b>`])}</div>`;
    },

    // 地域を埋めた点：大きさの点とフェーズの点
    region: () => {
        const region = REGIONS[CELLS.find(c => c.kind === 'ship' && CELLS[START_CELL].neighbors.includes(c.id)).region];
        const placed = Object.fromEntries([[START_CELL, CASTLE], ...region.cells.map(c => [c, SHIP])]);
        const size = region.cells.length;
        return `<div class="pic">${panel(estate(placed, [...region.cells, START_CELL]))}
            ${caption([`${size}マスの地域を埋めた`, `フェーズ${PHASES[0]}なら ${REGION_POINTS[size]} + ${PHASE_BONUS[0]} = <b>${REGION_POINTS[size] + PHASE_BONUS[0]}点</b>`])}</div>`;
    }
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
