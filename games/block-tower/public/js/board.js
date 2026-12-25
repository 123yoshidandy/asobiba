/** 塔の絵（正面と横の2面）と、番ごとの操作の欄の HTML。状態は持たない */

import { margin, freeSlots, pullable, countOf, HALF_LENGTH } from './tower.js';
import { SPEED_NAMES } from './game.js';

const ROW = 60;
const LEAN = 2;   // かたむきは大げさに描く
const HALF_VIEW = 240;
const GRIPS = ['ゆるい', 'ふつう', 'かたい'];
export const SLOT_NAMES = ['左', '中', '右'];

// 指で引いた長さ（px）と時間（ms）を、引く速さ 1〜5 と向きにする。短すぎれば null
export function pullFromDrag(dx, ms) {
    if (!(Math.abs(dx) >= 30)) return null;
    const v = Math.abs(dx) / Math.max(1, ms);
    const speed = v < 0.2 ? 1 : v < 0.45 ? 2 : v < 0.8 ? 3 : v < 1.4 ? 4 : 5;
    return { speed, dir: dx > 0 ? 1 : -1 };
}

export function wobble(tower) {
    const m = margin(tower);
    return m >= 35 ? { cls: 'calm', text: 'どっしり' } : m >= 18 ? { cls: 'sway', text: 'ぐらぐら' } : { cls: 'risky', text: '今にも倒れそう' };
}

const blockRect = (x, y, w, grip, cls, dots) => `<rect class="wood g${grip} ${cls}" x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${ROW - 4}" rx="8"/>${dots ? Array.from({ length: grip }, (_, i) => `<circle class="grip-dot" cx="${x + w / 2 + (i - (grip - 1) / 2) * 22}" cy="${y + ROW / 2}" r="7"/>`).join('') : ''}`;

// axis 0：正面（左右 x が見える）、1：横（前後 y が見える）
export function towerSvg(view, axis, sel, ghost) {
    const tower = view.tower;
    const rows = tower.length + (ghost ? 1 : 0);
    const height = rows * ROW + 26;
    const fallen = view.loser !== null;
    const layers = tower.map((layer, k) => {
        const y = height - 26 - (k + 1) * ROW;
        const shift = (axis === 0 ? layer.sx : layer.sy) * LEAN;
        const faces = k % 2 === axis;
        const picked = sel.layer === k;
        let body = '';
        if (faces) {
            layer.b.forEach((block, s) => {
                if (!block) return;
                const x = shift + (s - 1) * 100 + block.off - 50;
                body += blockRect(x, y, 100, block.grip, picked && sel.slot === s ? 'picked' : '', true);
            });
        } else {
            const block = layer.b.find(Boolean);
            body = blockRect(shift - HALF_LENGTH, y, HALF_LENGTH * 2, block.grip, `long ${picked ? 'picked-layer' : ''}`, false);
        }
        const fall = fallen ? `style="--fx:${(k % 3 - 1) * 60 + k * 6}px;--fy:${k * ROW * 0.75}px;--fr:${(k % 2 ? 1 : -1) * (10 + (k * 7) % 40)}deg"` : '';
        return `<g class="layer" ${fall}>${body}${picked ? `<rect class="row-mark" x="${-HALF_VIEW + 4}" y="${y}" width="${HALF_VIEW * 2 - 8}" height="${ROW}" rx="6"/>` : ''}</g><rect class="hit" data-layer="${k}" x="${-HALF_VIEW}" y="${y}" width="${HALF_VIEW * 2}" height="${ROW}"/>`;
    }).join('');
    return `<figure class="face"><figcaption>${axis === 0 ? '正面' : '横'}</figcaption><svg class="tower ${fallen ? 'fallen' : ''}" viewBox="${-HALF_VIEW} 0 ${HALF_VIEW * 2} ${height}" preserveAspectRatio="xMidYMax meet" role="img" aria-label="${axis === 0 ? '正面' : '横'}から見た塔（${tower.length}段）">${layers}<rect class="ground" x="${-HALF_VIEW}" y="${height - 26}" width="${HALF_VIEW * 2}" height="26"/></svg></figure>`;
}

export function renderTable(ctx) {
    const { view, who, sel } = ctx;
    const players = view.players.map(p => `<div class="who p${p.id} ${view.phase !== 'end' && view.turn === p.id ? 'active' : ''} ${view.loser === p.id ? 'broke' : ''}"><div>${who(p.id)}</div><small>${p.pulls}本</small></div>`).join('');
    const w = wobble(view.tower);
    const ghost = view.phase === 'place' && countOf(view.tower.at(-1)) === 3;
    const state = view.loser !== null ? '<span class="risky">倒れた！</span>' : `<span class="${w.cls}">${w.text}</span>`;
    return `<div class="players">${players}</div><div class="faces">${towerSvg(view, 0, sel, ghost)}${towerSvg(view, 1, sel, ghost)}</div><div class="state">塔の様子：${state}</div>`;
}

export function hintText(command, view) {
    if (command.type === 'place') return `${SLOT_NAMES[command.slot]}に載せる`;
    const grip = view.tower[command.layer].b[command.slot].grip;
    return `${command.layer + 1}段目の${SLOT_NAMES[command.slot]}を${SPEED_NAMES[command.speed - 1]}${grip === 0 ? '' : command.dir > 0 ? '右へ' : '左へ'}`;
}

export function message(ctx) {
    const { view, can, sel, who } = ctx;
    if (view.phase === 'end') return view.loser === null ? '引き分けです' : `${who(view.loser)}が塔を倒しました`;
    if (!can) return `${who(view.turn)}の番です`;
    if (view.phase === 'place') return 'いちばん上の、載せる場所を選ぶ';
    if (sel.slot === null || sel.slot === undefined) return sel.layer === null || sel.layer === undefined ? '抜く段を押す' : '抜く積み木を選ぶ';
    return '下の帯を左右へ引く（速さで変わる）';
}

export function renderActions(ctx) {
    const { view, sel, hint } = ctx;
    if (view.phase === 'place') {
        const free = freeSlots(view.tower);
        return `<div class="pick-row"><span class="act-label">上に載せる</span>${[0, 1, 2].map(s => `<button type="button" class="btn secondary ${hint?.type === 'place' && hint.slot === s ? 'recommended' : ''}" data-cmd='{"type":"place","slot":${s}}' ${free.includes(s) ? '' : 'disabled'}>${SLOT_NAMES[s]}</button>`).join('')}</div>`;
    }
    const can = pullable(view.tower);
    const layer = sel.layer ?? null;
    const blocks = layer === null ? [null, null, null] : view.tower[layer].b;
    const slots = [0, 1, 2].map(s => {
        const block = blocks[s];
        const ok = can.some(p => p.layer === layer && p.slot === s);
        const rec = hint?.type === 'pull' && hint.layer === layer && hint.slot === s;
        return `<button type="button" class="slot ${sel.slot === s ? 'on' : ''} ${rec ? 'recommended' : ''}" data-slot="${s}" ${ok ? '' : 'disabled'}><b>${SLOT_NAMES[s]}</b><small>${block ? GRIPS[block.grip] : '—'}</small></button>`;
    }).join('');
    const ready = layer !== null && sel.slot !== null && sel.slot !== undefined;
    const speeds = SPEED_NAMES.map((name, i) => `<button type="button" data-speed="${i + 1}" class="${sel.speed === i + 1 ? 'on' : ''}" aria-pressed="${sel.speed === i + 1}">${name}</button>`).join('');
    const pullBtn = (dir, label) => `<button type="button" class="btn primary ${ready && hint?.type === 'pull' && hint.dir === dir ? 'recommended' : ''}" data-pull="${dir}" ${ready ? '' : 'disabled'}>${label}</button>`;
    return `<div class="pick-row"><button type="button" class="step" data-step="-1" aria-label="下の段">▼</button><span class="layer-no">${layer === null ? '段' : `${layer + 1}段目`}</span><button type="button" class="step" data-step="1" aria-label="上の段">▲</button>${slots}</div>
<div class="segment speeds" role="group" aria-label="引く速さ">${speeds}</div>
<div class="pull-row">${pullBtn(-1, '◀引く')}<div class="drag ${ready ? 'ready' : ''}" data-drag><span class="drag-block">ここを左右へ引く</span></div>${pullBtn(1, '引く▶')}</div>`;
}

export function sound(before, view) {
    const last = view.last;
    if (!last || last.n === before.last?.n) return null;
    if (last.type === 'collapse') return 'capture';
    return last.type === 'pull' ? 'draw' : 'place';
}

export function resultRows(view) {
    return view.players.map(p => ({ seat: p.id, place: view.winners.includes(p.id) ? 1 : view.players.length, detail: `抜いた数 ${p.pulls}${view.loser === p.id ? '（塔を倒した）' : ''}` }))
        .sort((a, b) => a.place - b.place);
}
