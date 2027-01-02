/** 地図（SVG）と、段階ごとの操作の欄の HTML。状態は持たない */

import { COUNT, ISLANDS, MEMBERS, NEIGHBORS, TERRITORIES, SEA, LINKS } from './map.js';

const W = 340;
const H = 390;
const R = 24;
export const AMOUNTS = [{ value: 1, label: '1人' }, { value: 5, label: '5人' }, { value: 0, label: '全部' }];
export const PHASE_NAMES = { place: '増兵', attack: '攻撃', occupy: '進軍', move: '移動' };

const isSea = (a, b) => SEA.some(([x, y]) => x === a && y === b);

// 押せる領地（次に選べるところ）
export function targets(view, sel) {
    const me = view.turn;
    const own = view.owner.flatMap((o, i) => (o === me ? [i] : []));
    if (view.phase === 'place') return own;
    if (view.phase === 'occupy') return [];
    const reach = (from) => {
        const seen = new Set([from]);
        const queue = [from];
        while (queue.length) {
            for (const next of NEIGHBORS[queue.shift()]) {
                if (!seen.has(next) && view.owner[next] === me) { seen.add(next); queue.push(next); }
            }
        }
        seen.delete(from);
        return [...seen];
    };
    const goals = (from) => (view.phase === 'attack' ? NEIGHBORS[from].filter(i => view.owner[i] !== me) : reach(from));
    const froms = own.filter(i => view.armies[i] >= 2 && goals(i).length);
    return sel.from === null ? froms : [...new Set([...froms, ...goals(sel.from)])];
}

function islandShape(island) {
    const spots = MEMBERS[island].map(i => TERRITORIES[i]);
    const xs = spots.map(t => t.x);
    const ys = spots.map(t => t.y);
    const x = Math.min(...xs) - R - 6;
    const y = Math.min(...ys) - R - 3;
    const w = Math.max(...xs) - x + R + 6;
    const h = Math.max(...ys) - y + R + 3;
    return `<rect class="island" x="${x}" y="${y}" width="${w}" height="${h}" rx="30" fill="${ISLANDS[island].color}"/>`;
}

export function mapSvg(view, { sel = { from: null, to: null }, open = [], hint = [] } = {}) {
    const lanes = LINKS.map(([a, b]) => {
        const p = TERRITORIES[a];
        const q = TERRITORIES[b];
        return `<line class="${isSea(a, b) ? 'sea' : 'road'}" x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}"/>`;
    }).join('');
    const spots = TERRITORIES.map((t, i) => {
        const owner = view.owner[i];
        const cls = [`spot p${owner}`, sel.from === i ? 'from' : '', sel.to === i ? 'to' : '', open.includes(i) ? 'open' : '', hint.includes(i) ? 'recommended-spot' : ''].join(' ');
        return `<g class="${cls}" data-spot="${i}" role="button" aria-label="${t.name}（${ISLANDS[t.island].name}）、${owner + 1}番、兵${view.armies[i]}">
            <circle cx="${t.x}" cy="${t.y}" r="${R}"/><text class="t-name" x="${t.x}" y="${t.y - 8}">${t.name}</text><text class="t-army" x="${t.x}" y="${t.y + 11}">${view.armies[i]}</text><g class="badge"><circle cx="${t.x + 17}" cy="${t.y + 16}" r="8"/><text x="${t.x + 17}" y="${t.y + 19.5}">${owner + 1}</text></g></g>`;
    }).join('');
    return `<svg class="map" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${ISLANDS.map((_, i) => islandShape(i)).join('')}${lanes}${spots}</svg>`;
}

export function renderTable(ctx) {
    const { view, who, sel, hint, can } = ctx;
    const players = view.players.map(p => `<div class="who p${p.id} ${view.phase !== 'end' && view.turn === p.id ? 'active' : ''} ${p.out ? 'broke' : ''}"><div><span class="no">${p.id + 1}</span>${who(p.id)}</div><small>${p.spots}地・${p.army}人</small></div>`).join('');
    const marks = hint ? [hint.from, hint.to].filter(i => i !== undefined && i !== null) : [];
    return `<div class="players">${players}</div>${mapSvg(view, { sel, open: can ? targets(view, sel) : [], hint: marks })}<div class="legend">${ISLANDS.map((island, i) => `<span style="--ic:${island.color}" class="${view.owner[MEMBERS[i][0]] !== undefined && MEMBERS[i].every(s => view.owner[s] === view.owner[MEMBERS[i][0]]) ? `held p${view.owner[MEMBERS[i][0]]}` : ''}">${island.name.replace('の島', '')}+${island.bonus}</span>`).join('')}</div>`;
}

export function hintText(command) {
    const name = (i) => TERRITORIES[i].name;
    switch (command.type) {
        case 'place': return `${name(command.to)}に${command.n}人置く`;
        case 'attack': return `${name(command.from)}から${name(command.to)}を攻める`;
        case 'occupy': return `${command.n}人を進める`;
        case 'move': return `${name(command.from)}から${name(command.to)}へ${command.n}人`;
        case 'endAttack': return '攻撃を終える';
        default: return '移動せずに番を終える';
    }
}

export function battleText(battle) {
    if (!battle) return '';
    return `攻 ${battle.att.join(' ')} ／ 守 ${battle.def.join(' ')}　失った兵 攻${battle.lost[0]}・守${battle.lost[1]}`;
}

export function message(ctx) {
    const { view, can, sel, who } = ctx;
    if (view.phase === 'end') return `${view.winners.map(who).join('・')}の勝ち`;
    if (!can) return `${who(view.turn)}の${PHASE_NAMES[view.phase]}の番です`;
    if (view.phase === 'place') {
        if (sel.to === null) return `置く領地を押す（残り${view.reserve}人）`;
        const n = sel.amount === 0 ? view.reserve : Math.min(sel.amount, view.reserve);
        return `もう一度押すと、${TERRITORIES[sel.to].name}に${n}人置く`;
    }
    if (view.phase === 'occupy') return `${TERRITORIES[view.pending.to].name}へ進める兵を選ぶ`;
    if (sel.from === null && !targets(view, sel).length) {
        return view.phase === 'attack' ? '攻められる領地はありません。「攻撃終了」を押してください' : '移動できる兵はありません。「移動せず番を終える」を押してください';
    }
    if (sel.from === null) return view.phase === 'attack' ? '攻める元の領地を押す' : '動かす元の領地を押す';
    if (sel.to === null) return view.phase === 'attack' ? '攻める先を押す' : '移動する先を押す';
    return `${TERRITORIES[sel.from].name} → ${TERRITORIES[sel.to].name}`;
}

const button = (command, label, cls = 'secondary', rec = false) => `<button type="button" class="btn ${cls} ${rec ? 'recommended' : ''}" ${command ? `data-cmd='${JSON.stringify(command)}'` : 'disabled'}>${label}</button>`;
const uniq = (list) => [...new Map(list.map(o => [o.n, o])).values()];

export function renderActions(ctx) {
    const { view, sel, hint } = ctx;
    const rec = (type) => hint?.type === type;
    if (view.phase === 'place') {
        return `<span class="act-label">1回で置く数</span><div class="segment amounts" role="group" aria-label="1回で置く数">${AMOUNTS.map(a => `<button type="button" data-amount="${a.value}" class="${sel.amount === a.value ? 'on' : ''}" aria-pressed="${sel.amount === a.value}">${a.label}</button>`).join('')}</div>`;
    }
    if (view.phase === 'occupy') {
        const { min, max } = view.pending;
        const list = uniq([{ n: min, label: '少なく' }, { n: Math.round((min + max) / 2), label: '半分' }, { n: max, label: '全部' }]);
        return list.map(o => button({ type: 'occupy', n: o.n }, `${o.label} ${o.n}`, 'secondary', rec('occupy') && hint.n === o.n)).join('');
    }
    const ready = sel.from !== null && sel.to !== null;
    if (view.phase === 'attack') {
        const attack = (all) => (ready ? { type: 'attack', from: sel.from, to: sel.to, all } : null);
        return `${button(attack(false), '1回', 'primary')}${button(attack(true), '一気に', 'primary', rec('attack') && hint.from === sel.from && hint.to === sel.to)}${button({ type: 'endAttack' }, '攻撃終了', 'secondary', rec('endAttack'))}`;
    }
    const max = ready ? view.armies[sel.from] - 1 : 0;
    const moves = ready ? uniq([{ n: 1, label: '' }, { n: Math.ceil(max / 2), label: '' }, { n: max, label: '' }])
        .map(o => button({ type: 'move', from: sel.from, to: sel.to, n: o.n }, `${o.n}人`, 'primary', rec('move') && hint.n === o.n)).join('') : '';
    return `${moves}${button({ type: 'skip' }, ready ? 'やめて終了' : '移動せず番を終える', 'secondary', rec('skip'))}`;
}

export function sound(before, view) {
    const last = view.last;
    if (!last || last.n === before.last?.n) return null;
    if (last.type === 'attack') return last.taken ? 'capture' : 'dice';
    return 'place';
}

export function resultRows(view) {
    const score = (p) => (view.winners.includes(p.id) ? 1e9 : 0) + p.spots * 10000 + p.army;
    return [...view.players].sort((a, b) => score(b) - score(a))
        .map((p) => ({ seat: p.id, place: view.winners.includes(p.id) ? 1 : 1 + view.players.filter(o => score(o) > score(p)).length, detail: `領地 ${p.spots}/${COUNT}・兵 ${p.army}` }));
}
