/**
 * 間違い探し（1人）。DOM に依存しない
 * 絵は部品（parts.js）を種から並べて作り、もう1枚との違いを、難しさごとの数だけ作る。同じ種と難しさからは同じ絵になる
 *
 * 違いの種類（DIFF_TYPES）と、見て分かるための決まり（RULES）
 * - color：色。明るさも minLuma 以上違う色にする（背景と近い色は使わない）
 * - size：大きさ。scale の倍率で、幅か高さが minDelta 以上変わる
 * - flip：向き（左右の反転）。向きのある部品だけ
 * - presence：有無（片方の絵にだけある）
 * - count：飾りの個数（±1）
 * - position：位置。minMove 以上ずらす
 * 部品どうしの箱は重ねないので、違いがほかの部品に隠れない
 *
 * 操作（applyCommand）：tap { x, y }（絵の中の位置）・hint。記録（log）から同じ局面を再現できる
 */

import { PARTS, KINDS, PALETTE, luma } from './parts.js';
import { createRandom, shuffle } from './random.js';

export const W = 360;
export const H = 270;
export const HORIZON = 112;
export const GROUND = '#a9cf7e';
export const SKY = '#cbe8f6';
export const GAP = 5;          // 部品の箱の間
export const TOUCH = 44;       // 押して当たる箱の一辺の下限
export const DIFF_TYPES = ['color', 'size', 'flip', 'presence', 'count', 'position'];

export const RULES = { minLuma: 60, minDelta: 11, minMove: 28, maxMove: 70, minSide: 26, minBg: 70 };

export const LEVELS = {
    easy: { name: 'やさしい', diffs: 5, items: 12, grow: 1.5, shrink: 0.65, types: ['color', 'size', 'presence', 'position'] },
    normal: { name: 'ふつう', diffs: 6, items: 17, grow: 1.4, shrink: 0.7, types: DIFF_TYPES },
    hard: { name: 'むずかしい', diffs: 7, items: 22, grow: 1.35, shrink: 0.74, types: DIFF_TYPES }
};
export const levelOf = (level) => (Object.hasOwn(LEVELS, level) ? level : 'normal');

const distance = (a, b) => {
    const [x, y] = [a, b].map(h => parseInt(h.slice(1), 16));
    return Math.hypot((x >> 16) - (y >> 16), ((x >> 8) & 255) - ((y >> 8) & 255), (x & 255) - (y & 255));
};
export const background = (zone) => (zone === 'sky' ? SKY : GROUND);
export const colorsFor = (zone) => PALETTE.filter(c => distance(c, background(zone)) >= RULES.minBg);

export const boxOf = (item) => ({ x: item.x, y: item.y, w: PARTS[item.kind].w * item.scale, h: PARTS[item.kind].h * item.scale });
export const overlaps = (a, b, gap = GAP) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

// 空の部品は地平線より上、地面の部品は足元が地平線より下
function inZone(box, zone) {
    if (box.x < 3 || box.x + box.w > W - 3) return false;
    if (zone === 'sky') return box.y >= 3 && box.y + box.h <= HORIZON;
    return box.y >= HORIZON - 34 && box.y + box.h >= HORIZON + 14 && box.y + box.h <= H - 3;
}

const free = (box, others, zone) => inZone(box, zone) && others.every(o => !overlaps(box, o));
const round = (v) => Math.round(v * 10) / 10;

function place(random, kind, scale, others) {
    const { zone } = PARTS[kind];
    const w = PARTS[kind].w * scale;
    const h = PARTS[kind].h * scale;
    const [top, bottom] = zone === 'sky' ? [3, HORIZON - h] : [Math.max(HORIZON - 34, HORIZON + 14 - h), H - 3 - h];
    for (let i = 0; i < 80; i++) {
        const box = { x: round(3 + random() * (W - 6 - w)), y: round(top + random() * Math.max(0, bottom - top)), w, h };
        if (free(box, others, zone)) return box;
    }
    return null;
}

function buildItems(random, count) {
    const sky = shuffle(KINDS.filter(k => PARTS[k].zone === 'sky'), random);
    const ground = shuffle(KINDS.filter(k => PARTS[k].zone === 'ground'), random);
    const skyCount = Math.round(count * 0.3);
    const kinds = [...Array.from({ length: skyCount }, (_, i) => sky[i % sky.length]), ...Array.from({ length: count - skyCount }, (_, i) => ground[i % ground.length])];
    const items = [];
    for (const kind of kinds) {
        const part = PARTS[kind];
        const scale = round(0.9 + random() * 0.2);
        const box = place(random, kind, scale, items.map(boxOf));
        if (!box) continue;
        const colors = colorsFor(part.zone);
        const [min, max] = part.count ?? [0, 0];
        items.push({
            kind, scale, x: box.x, y: box.y,
            color: colors[Math.floor(random() * colors.length)],
            flip: Boolean(part.directional) && random() < 0.5,
            ...(part.count ? { count: min + Math.floor(random() * (max - min + 1)) } : {})
        });
    }
    return items;
}

// 違いを1つ作る。できなければ null。taken：両方の絵で使っている箱
function change(type, random, item, taken, conf) {
    const part = PARTS[item.kind];
    const box = boxOf(item);
    if (type === 'color') {
        if (part.tint === false) return null;
        const list = colorsFor(part.zone).filter(c => Math.abs(luma(c) - luma(item.color)) >= RULES.minLuma);
        if (!list.length) return null;
        return { after: { ...item, color: list[Math.floor(random() * list.length)] }, regions: [box] };
    }
    if (type === 'flip') return part.directional ? { after: { ...item, flip: !item.flip }, regions: [box] } : null;
    if (type === 'count') {
        if (!part.count) return null;
        const [min, max] = part.count;
        const up = item.count >= max ? false : item.count <= min ? true : random() < 0.5;
        return { after: { ...item, count: item.count + (up ? 1 : -1) }, regions: [box] };
    }
    if (type === 'presence') return Math.min(box.w, box.h) >= RULES.minSide ? { after: null, regions: [box] } : null;
    const others = taken.filter(t => t.item !== item).map(t => t.box);
    if (type === 'size') {
        const factors = shuffle([conf.grow, conf.shrink], random);
        for (const factor of factors) {
            const scale = round(item.scale * factor);
            const w = part.w * scale;
            const h = part.h * scale;
            if (Math.max(Math.abs(w - box.w), Math.abs(h - box.h)) < RULES.minDelta || Math.min(w, h) < 18) continue;
            // 足元の真ん中を動かさずに大きさを変える
            const next = { x: round(box.x + (box.w - w) / 2), y: round(box.y + box.h - h), w, h };
            if (free(next, others, part.zone)) return { after: { ...item, scale, x: next.x, y: next.y }, regions: [box, next] };
        }
        return null;
    }
    for (let i = 0; i < 120; i++) {
        const angle = random() * Math.PI * 2;
        const move = RULES.minMove + random() * (RULES.maxMove - RULES.minMove);
        const next = { ...box, x: round(box.x + Math.cos(angle) * move), y: round(box.y + Math.sin(angle) * move) };
        if (Math.hypot(next.x - box.x, next.y - box.y) < RULES.minMove) continue;
        if (free(next, others, part.zone)) return { after: { ...item, x: next.x, y: next.y }, regions: [box, next] };
    }
    return null;
}

function build(random, conf) {
    const items = buildItems(random, conf.items);
    const taken = items.map(item => ({ item, box: boxOf(item) }));
    const order = shuffle(items.map((_, i) => i), random);
    // 種類がかたよらないように、種類を順に回す
    const types = shuffle([...conf.types], random);
    const changes = new Map();
    let turn = 0;
    while (changes.size < conf.diffs && turn < conf.diffs * types.length * 2) {
        const type = types[turn++ % types.length];
        for (const id of order) {
            if (changes.has(id)) continue;
            const made = change(type, random, items[id], taken, conf);
            if (!made) continue;
            // 有無は、どちらの絵から消すかも決める
            changes.set(id, { type, id, after: made.after, regions: made.regions, side: type === 'presence' && random() < 0.5 ? 'a' : 'b' });
            made.regions.forEach(box => taken.push({ item: items[id], box }));
            break;
        }
    }
    const list = [...changes.values()];
    const a = [];
    const b = [];
    items.forEach((item, id) => {
        const diff = changes.get(id);
        if (!diff) { a.push(item); b.push(item); return; }
        if (diff.type === 'presence') { (diff.side === 'a' ? b : a).push(item); return; }
        a.push(item);
        b.push(diff.after);
    });
    // 手前の部品（足元が下）を後に描く
    const sort = (list) => [...list].sort((p, q) => (boxOf(p).y + boxOf(p).h) - (boxOf(q).y + boxOf(q).h));
    return { a: sort(a), b: sort(b), diffs: list.map(({ type, regions, id }) => ({ type, id, regions })) };
}

// 2枚の絵と違い。違いの数がそろうまで作り直す（種から決まる）
export function generate(seed, level = 'normal') {
    const conf = LEVELS[levelOf(level)];
    const random = createRandom(seed);
    for (let i = 0; i < 50; i++) {
        const scene = build(random, conf);
        if (scene.diffs.length === conf.diffs) return scene;
    }
    throw new Error('絵を作れませんでした');
}

export function createGame(seed, level = 'normal') {
    level = levelOf(level);
    return { seed: seed >>> 0, level, scene: generate(seed >>> 0, level), found: [], hinted: [], misses: 0, phase: 'play', log: [] };
}

export const hitBox = ({ x, y, w, h }) => {
    const bw = Math.max(TOUCH, w + 8);
    const bh = Math.max(TOUCH, h + 8);
    return { x: x + w / 2 - bw / 2, y: y + h / 2 - bh / 2, w: bw, h: bh };
};

// 押した点に当たる違い（複数なら中心が近いもの）。なければ -1
export function diffAt(scene, x, y, skip = []) {
    let best = -1;
    let near = Infinity;
    scene.diffs.forEach((diff, index) => {
        if (skip.includes(index)) return;
        for (const region of diff.regions) {
            const box = hitBox(region);
            if (x < box.x || y < box.y || x > box.x + box.w || y > box.y + box.h) continue;
            const d = Math.hypot(x - (box.x + box.w / 2), y - (box.y + box.h / 2));
            if (d < near) { near = d; best = index; }
        }
    });
    return best;
}

// ヒントで示す違い（まだ見つけていないもの。出したことがあるものを先に）
export function suggest(game) {
    if (game.phase !== 'play') return null;
    const left = game.scene.diffs.map((_, i) => i).filter(i => !game.found.includes(i));
    return left.find(i => game.hinted.includes(i)) ?? left[0] ?? null;
}

// 返す：できごと（{ type: 'found' | 'miss' | 'hint' | 'again', index }）。できない操作は null
export function applyCommand(game, command) {
    if (game.phase !== 'play' || !command) return null;
    if (command.type === 'hint') {
        const index = suggest(game);
        if (index === null) return null;
        if (!game.hinted.includes(index)) game.hinted.push(index);
        game.log.push({ type: 'hint' });
        return { type: 'hint', index };
    }
    const { x, y } = command;
    if (command.type !== 'tap' || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > W || y > H) return null;
    const index = diffAt(game.scene, x, y, game.found);
    if (index < 0) {
        // 見つけた所をもう一度押しても、はずれにしない（記録にも入れない）
        const again = diffAt(game.scene, x, y);
        if (again >= 0) return { type: 'again', index: again };
        game.misses++;
        game.log.push({ type: 'tap', x, y });
        return { type: 'miss' };
    }
    game.found.push(index);
    game.log.push({ type: 'tap', x, y });
    if (game.found.length === game.scene.diffs.length) game.phase = 'clear';
    return { type: 'found', index };
}

export const persist = (game) => ({ seed: game.seed, level: game.level, log: game.log.map(c => ({ ...c })) });

export function replay(seed, level, log) {
    const game = createGame(seed, level);
    for (const command of log) applyCommand(game, command);
    return game;
}

// 保存から戻す。壊れていれば null
export function restore(saved) {
    if (!saved || !Number.isInteger(saved.seed) || !Object.hasOwn(LEVELS, saved.level) || !Array.isArray(saved.log)) return null;
    try {
        const game = replay(saved.seed, saved.level, saved.log);
        return game.phase === 'play' ? game : null;
    } catch {
        return null;
    }
}
