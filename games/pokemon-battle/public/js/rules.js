/**
 * 盤の判定と戦術ルールの評価（状態を変えない）
 * ゲーム（game.js）とビュー（game-view.js）の両方に同じ形の { map, sides } があるので、どちらにも使える
 * マスは { x, y }。距離は縦横の歩数（マンハッタン距離）
 */

import { W, H, MOVES, EFFECTS, LOW_HP, STATUSES, PARALYZE_SLOW, SKIPPABLE } from './data.js';
import { ROLL_MIN, ROLL_MAX, ROLL_TOP } from './damage.js';
import { strike, accuracyOf } from './traits.js';

export const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export const inside = (x, y) => x >= 0 && x < W && y >= 0 && y < H;
export const key = (c) => c.y * W + c.x;
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

export const alive = (u) => !u.fainted;
export const unitsOf = (s, seat) => s.sides?.[seat]?.units ?? [];
export const enemiesOf = (s, seat) => unitsOf(s, 1 - seat).map((u, i) => ({ u, i })).filter(e => alive(e.u));

function blockSet(s) {
    return new Set(s.map.blocks.map(([x, y]) => y * W + x));
}

/* ---- 版2の判定（版1の局面には ver も地形も状態もないので、結果は変わらない） ---- */

export const verOf = (s) => s.ver ?? 1;

const has = (list, c) => !!list?.some(([x, y]) => x === c.x && y === c.y);
export const terrainAt = (s, c) => ['grass', 'water', 'high'].find(t => has(s.map[t], c)) ?? null;

// マス at から撃つときの射程（高台は、射程2以上の技が +1）
export function rangeOf(s, moveId, at) {
    const { range } = MOVES[moveId];
    return range + (range >= 2 && has(s.map.high, at) ? 1 : 0);
}

export const movOf = (u) => (u.stages
    ? Math.max(1, u.mov + u.stages.spe - (u.status === 'par' ? PARALYZE_SLOW : 0) + (u.ability === 'speedy' || u.ability === 'quickattack' ? 1 : 0) + (u.item === 'scarf' ? 1 : 0))
    : u.mov);

// 期待ダメージ（乱数の平均と命中率）。at は撃つマス
export function expectedOf(s, seat, u, t, moveId, at = u) {
    return strike(s, seat, u, t, moveId, (ROLL_MIN + ROLL_MAX) / 2, at).damage * accuracyOf(s, u, t, moveId) / 100;
}

export const isSelfMove = (moveId) => !!MOVES[moveId].self;
export const isAttack = (moveId) => MOVES[moveId].cat !== 'st';
// まもるは、続けて使えない
export const selfUsable = (s, u, moveId) => isSelfMove(moveId) && !(MOVES[moveId].protect && u.protectRound > 0 && u.protectRound >= s.round - 1);

// 能力の段階の上限（すばやさは移動に効くので狭い）
export const stageLimit = (k) => (k === 'spe' ? 2 : 6);

// 使っても何も変わらない回復技・積み技の理由。効くなら null（使うことはできる）
export function wastedReason(u, moveId) {
    const { heal, boost } = MOVES[moveId];
    if (!heal && !boost) return null;
    const full = u.hp >= u.maxHp;
    const maxed = !!boost && Object.entries(boost).every(([k, n]) => u.stages[k] * Math.sign(n) >= stageLimit(k));
    if ((heal && !full) || (boost && !maxed)) return null;
    // 能力が上限でも、使うとこのフェイズの終わりに戻らない
    if (!heal) return '能力は上限。戻るのは防げる';
    return boost ? 'HPも能力も上限' : 'HPは満タンなので、効かない';
}

// シンクロで、かけた側にも同じ状態異常がかかるか
export const syncsBack = (t, by, status) => t.ability === 'synchronize' && !by.fainted && canInflict(by, status);

// 状態異常がかからない相手か（でんじはは、じめんにも効かない）
export function immuneTo(types, status, moveId = null) {
    if (moveId === 'thunderwave' && types.includes('ground')) return true;
    return STATUSES[status].immune.some(t => types.includes(t));
}

const needsSwim = (u) => !u.types.includes('water') && !u.types.includes('flying');

// 水があるマップの移動：水に入るのは2歩分
function reachableWet(s, u, blocks, foes, move) {
    const water = new Set(s.map.water.map(([x, y]) => y * W + x));
    const swim = needsSwim(u);
    const seen = new Map([[key(u), { x: u.x, y: u.y, steps: 0 }]]);
    const queue = [seen.get(key(u))];
    for (let head = 0; head < queue.length; head++) {
        const c = queue[head];
        for (const [dx, dy] of DIRS) {
            const x = c.x + dx;
            const y = c.y + dy;
            const k = y * W + x;
            if (!inside(x, y) || blocks.has(k) || foes.has(k)) continue;
            const steps = c.steps + (swim && water.has(k) ? 2 : 1);
            if (steps > move || (seen.has(k) && seen.get(k).steps <= steps)) continue;
            const next = { x, y, steps };
            seen.set(k, next);
            queue.push(next);
        }
    }
    return seen;
}

// 状態異常がかけられる相手か（もう状態異常なら、かからない）
export const canInflict = (t, status, moveId = null) => !t.status && !immuneTo(t.types, status, moveId);

// 攻撃の前に見せる見込み。low・high は当たったときのダメージ、acc は命中率
export function forecast(s, seat, i, m, target) {
    const ver = verOf(s);
    const u = unitsOf(s, seat)[i];
    const t = unitsOf(s, 1 - seat)[target];
    const moveId = u.moves[m];
    const low = strike(s, seat, u, t, moveId, ROLL_MIN);
    const top = strike(s, seat, u, t, moveId, ROLL_TOP);
    const high = top.damage;
    // ダメージがないか、相手にかけられない状態異常なら、追加効果（反動も）は起きない
    const added = EFFECTS[moveId];
    const noExtra = !!added && (high === 0 || (!!added.status && !canInflict(t, added.status, moveId)));
    return {
        low: low.damage, high, eff: low.eff,
        acc: Math.round(accuracyOf(s, u, t, moveId)),
        stab: ver >= 2 && isAttack(moveId) && (u.types.includes(MOVES[moveId].type) || u.ability === 'protean'),
        ...(ver >= 3 ? { tags: top.tags } : {}),
        ko: !isAttack(moveId) ? null : low.damage >= t.hp ? 'sure' : high >= t.hp ? 'maybe' : null,
        guarded: !!t.guard,
        ...statusBlock(t, moveId),
        ...(ver >= 3 ? syncNote(u, t, moveId) : {}),
        ...(noExtra ? { extra: false } : {})
    };
}

// 状態異常をかける技が効かないわけ。効くなら何も足さない
function statusBlock(t, moveId) {
    const { status } = MOVES[moveId];
    if (!status) return {};
    if (t.status) return { blocked: '相手はもう状態異常なので、効かない' };
    if (immuneTo(t.types, status, moveId)) return { blocked: 'このタイプの相手には効かない' };
    return t.item === 'lum' && !t.itemUsed ? { blocked: '相手のラムのみで、すぐ治る' } : {};
}

// 状態異常の技がシンクロで返るときの見込み
function syncNote(u, t, moveId) {
    const { status } = MOVES[moveId];
    if (!status || t.guard || !canInflict(t, status, moveId) || !syncsBack(t, u, status)) return {};
    return { mirror: status, ...(u.item === 'lum' && !u.itemUsed ? { mirrorCured: true } : {}) };
}

// 動けるマス（自分のマスを含む）。味方は通り抜けられるが、止まれない。敵と岩は通れない
// 戻り値：Map(key → { x, y, steps })
export function reachable(s, seat, i) {
    const u = unitsOf(s, seat)[i];
    const blocks = blockSet(s);
    const foes = new Set(enemiesOf(s, seat).map(e => key(e.u)));
    const friends = new Set(unitsOf(s, seat).filter((f, j) => j !== i && alive(f)).map(key));
    const move = movOf(u);
    if (s.map.water?.length) {
        const wet = reachableWet(s, u, blocks, foes, move);
        for (const k of friends) wet.delete(k);
        return wet;
    }
    const seen = new Map([[key(u), { x: u.x, y: u.y, steps: 0 }]]);
    const queue = [{ x: u.x, y: u.y, steps: 0 }];
    for (let head = 0; head < queue.length; head++) {
        const c = queue[head];
        if (c.steps >= move) continue;
        for (const [dx, dy] of DIRS) {
            const x = c.x + dx;
            const y = c.y + dy;
            const k = y * W + x;
            if (!inside(x, y) || seen.has(k) || blocks.has(k) || foes.has(k)) continue;
            const next = { x, y, steps: c.steps + 1 };
            seen.set(k, next);
            queue.push(next);
        }
    }
    for (const k of friends) seen.delete(k);
    return seen;
}

// 岩だけをよけた、あるマスから各マスへの歩数（ユニットは無視）。遠くの敵へ近づくときに使う
// mover を渡すと、水に入る歩数を2と数える
export function distanceField(s, from, mover = null) {
    const blocks = blockSet(s);
    const water = new Set(mover && needsSwim(mover) ? (s.map.water ?? []).map(([x, y]) => y * W + x) : []);
    const d = new Array(W * H).fill(Infinity);
    d[key(from)] = 0;
    const queue = [from];
    for (let head = 0; head < queue.length; head++) {
        const c = queue[head];
        for (const [dx, dy] of DIRS) {
            const x = c.x + dx;
            const y = c.y + dy;
            const k = y * W + x;
            // 水を通る道は、先に見つけた道より短くなったら置き直す（逆向きにたどるので、重いのは出る側のマス）
            const next = d[key(c)] + (water.has(key(c)) ? 2 : 1);
            if (!inside(x, y) || blocks.has(k) || d[k] <= next) continue;
            d[k] = next;
            queue.push({ x, y });
        }
    }
    return d;
}

// 相手に使う技の候補：動けるマス × 技 × 届く敵。exp は期待ダメージ（版2の補助の技は 0）
export function attackOptions(s, seat, i, cells = reachable(s, seat, i)) {
    const u = unitsOf(s, seat)[i];
    const foes = enemiesOf(s, seat);
    const options = [];
    for (const c of cells.values()) {
        u.moves.forEach((moveId, m) => {
            if (isSelfMove(moveId)) return;
            const range = rangeOf(s, moveId, c);
            for (const e of foes) {
                if (dist(c, e.u) <= range) {
                    const exp = e.u.guard ? 0 : expectedOf(s, seat, u, e.u, moveId, c);
                    options.push({ to: { x: c.x, y: c.y }, steps: c.steps, move: m, target: e.i, exp });
                }
            }
        });
    }
    return options;
}

// 今いるマスから技 m で届く敵
export function targetsFrom(s, seat, i, at, m) {
    const u = unitsOf(s, seat)[i];
    if (isSelfMove(u.moves[m])) return [];
    return enemiesOf(s, seat).filter(e => dist(at, e.u) <= rangeOf(s, u.moves[m], at)).map(e => e.i);
}

// 条件を満たすか
export function conditionMet(s, seat, i, cond, options) {
    const u = unitsOf(s, seat)[i];
    if (cond === 'inRange') return options.length > 0;
    if (cond === 'lowHp') return u.hp <= u.maxHp * LOW_HP;
    const foe = (o) => unitsOf(s, 1 - seat)[o.target];
    if (cond === 'canKo') return options.some(o => !foe(o).guard && strike(s, seat, u, foe(o), u.moves[o.move], ROLL_MIN, o.to).damage >= foe(o).hp);
    if (cond === 'weakness') return options.some(o => strike(s, seat, u, foe(o), u.moves[o.move], ROLL_MAX, o.to).eff > 1);
    if (cond === 'adjacent') return enemiesOf(s, seat).some(e => dist(e.u, u) === 1);
    return cond === 'always';
}

// 同点を決めるマスの番号（小さいほうを選ぶ）。版4は、席1では盤を180度回した番号にして、席で向きが偏らないようにする
export const tieKey = (s, seat, c) => (verOf(s) >= 4 && seat === 1 ? W * H - 1 - key(c) : key(c));

// 候補を比べる：先の値が大きいほうを選ぶ。同じなら歩数が少ないほう、マスの番号（cell）が小さいほう（決定的にする）
function best(cell, list, ...scores) {
    let top = null;
    let topVals = null;
    for (const item of list) {
        const vals = [...scores.map(f => f(item)), -(item.steps ?? 0), -cell(item.to ?? item)];
        if (!topVals || greater(vals, topVals)) {
            top = item;
            topVals = vals;
        }
    }
    return top;
}

function greater(a, b) {
    for (let j = 0; j < a.length; j++) {
        if (a[j] !== b[j]) return a[j] > b[j];
    }
    return false;
}

const minFoeDist = (s, seat, c) => Math.min(...enemiesOf(s, seat).map(e => dist(c, e.u)));
const stay = (u) => ({ to: { x: u.x, y: u.y }, move: null, target: null });

// 敵 t へ近づく：岩をよけた歩数がいちばん小さくなるマスへ動き、攻撃はしない
function approach(s, seat, i, t, cells) {
    const field = distanceField(s, t);
    const c = best(x => tieKey(s, seat, x), [...cells.values()].map(c => ({ ...c, to: c })), c => -field[key(c)]);
    return { to: { x: c.x, y: c.y }, move: null, target: null };
}

const asCommand = (o) => ({ to: { ...o.to }, move: o.move, target: o.target });

const useSelf = (u, m) => ({ to: { x: u.x, y: u.y }, move: m, target: null });

// 版2の行動「回復かまもる」。できなければ null
function planHeal(s, seat, i) {
    const u = unitsOf(s, seat)[i];
    const heal = u.moves.findIndex(id => MOVES[id].heal);
    if (heal >= 0 && u.hp <= u.maxHp * 0.6) return useSelf(u, heal);
    const guard = u.moves.findIndex(id => MOVES[id].protect && selfUsable(s, u, id));
    const threatened = enemiesOf(s, seat).some(e => dist(e.u, u) <= movOf(e.u) + 2);
    return guard >= 0 && threatened ? useSelf(u, guard) : null;
}

// 版2の行動「能力を上げるか状態異常にする」。できなければ null
function planSupport(s, seat, i, all) {
    const u = unitsOf(s, seat)[i];
    const boost = u.moves.findIndex(id => MOVES[id].boost && Object.keys(MOVES[id].boost).every(k => u.stages[k] <= 0));
    if (boost >= 0) return useSelf(u, boost);
    const foes = unitsOf(s, 1 - seat);
    const list = all.filter(o => {
        const { status } = MOVES[u.moves[o.move]];
        const t = foes[o.target];
        return status && !t.status && !t.guard && !immuneTo(t.types, status, u.moves[o.move]);
    });
    return list.length ? asCommand(best(x => tieKey(s, seat, x), list, o => foes[o.target].hp, o => minFoeDist(s, seat, o.to))) : null;
}

// 行動 act を、操作 { to, move, target } にする（move・target が null なら待機）
export function planAction(s, seat, i, act, cells = reachable(s, seat, i), all = attackOptions(s, seat, i, cells)) {
    const u = unitsOf(s, seat)[i];
    let foes = enemiesOf(s, seat);
    let options = all.filter(o => isAttack(u.moves[o.move]));
    // 版6：こうかのない攻撃（相手が回復するものを含む）は選ばず、傷つけられる相手を狙う。まもっている相手は今までどおり
    if (verOf(s) >= 6) {
        const works = (moveId, t, at) => {
            const hit = strike(s, seat, u, t, moveId, ROLL_MAX, at);
            return hit.damage > 0 || !!hit.veil; // ばけのかわは、はがすために当てる
        };
        options = options.filter(o => works(u.moves[o.move], unitsOf(s, 1 - seat)[o.target], o.to));
        const hurtable = foes.filter(e => u.moves.some(m => isAttack(m) && works(m, e.u, u)));
        if (hurtable.length) foes = hurtable;
    }
    const cell = (c) => tieKey(s, seat, c);
    if (act === 'wait' || foes.length === 0) return stay(u);
    // 版5の2つは、狙える敵がいなければ null（戦術ルールは次の行へ）
    if (act === 'ko' || act === 'weakness') {
        const them = unitsOf(s, 1 - seat);
        const list = options.filter(o => {
            const t = them[o.target];
            const hit = strike(s, seat, u, t, u.moves[o.move], (ROLL_MIN + ROLL_MAX) / 2, o.to);
            return !t.guard && (act === 'ko' ? hit.damage >= t.hp : hit.eff > 1 && hit.damage > 0);
        });
        return list.length ? asCommand(best(cell, list, o => o.exp)) : null;
    }
    if (act === 'heal') return planHeal(s, seat, i) ?? planAction(s, seat, i, 'kite', cells, all);
    if (act === 'support') return planSupport(s, seat, i, all) ?? planAction(s, seat, i, 'nearest', cells, all);
    if (act === 'kite') {
        if (options.length) return asCommand(best(cell, options, o => minFoeDist(s, seat, o.to), o => o.exp));
        const c = best(cell, [...cells.values()].map(c => ({ ...c, to: c })), c => minFoeDist(s, seat, c));
        return { to: { x: c.x, y: c.y }, move: null, target: null };
    }
    if (act === 'weakest') {
        if (options.length) {
            const targets = [...new Set(options.map(o => o.target))];
            // 版4：残り HP が同じ相手は、番号の小さいほう（動けるマスを調べる向きに左右されないようにする）
            if (verOf(s) >= 4) targets.sort((a, b) => a - b);
            const t = targets.reduce((a, b) => (unitsOf(s, 1 - seat)[b].hp < unitsOf(s, 1 - seat)[a].hp ? b : a));
            return asCommand(best(cell, options.filter(o => o.target === t), o => o.exp));
        }
        const t = foes.reduce((a, b) => (b.u.hp < a.u.hp ? b : a));
        return approach(s, seat, i, t.u, cells);
    }
    // nearest：今いる場所から最も近い敵（同じなら HP の少ない敵）
    const t = foes.reduce((a, b) => {
        const da = dist(u, a.u);
        const db = dist(u, b.u);
        return db < da || (db === da && b.u.hp < a.u.hp) ? b : a;
    });
    const onT = options.filter(o => o.target === t.i);
    if (onT.length) return asCommand(best(cell, onT, o => o.exp));
    return approach(s, seat, i, t.u, cells);
}

// 戦術ルールを上から評価し、最初に合ったルールの行動を返す。どれも合わなければ「最も近い敵を攻撃」
export function planTactics(s, seat, i, rules = unitsOf(s, seat)[i].rules ?? []) {
    const cells = reachable(s, seat, i);
    const all = attackOptions(s, seat, i, cells);
    const moves = unitsOf(s, seat)[i].moves;
    const options = all.filter(o => isAttack(moves[o.move]));
    for (const [n, rule] of rules.entries()) {
        if (!conditionMet(s, seat, i, rule.cond, options)) continue;
        const plan = planAction(s, seat, i, rule.act, cells, all);
        if (plan) return { ...plan, rule: n };
    }
    return { ...planAction(s, seat, i, 'nearest', cells, all), rule: null };
}

// 絶対に働かない行：上に「常時」で必ず手が決まる行（飛ばされない行動）があるもの。行ごとに true / false
export function deadRules(rules) {
    const cut = rules.findIndex(r => r.cond === 'always' && !SKIPPABLE.includes(r.act));
    return rules.map((r, i) => cut >= 0 && i > cut);
}

// 決着の判定用：残りHPの割合の合計
export const hpScore = (s, seat) => unitsOf(s, seat).reduce((sum, u) => sum + Math.max(0, u.hp) / u.maxHp, 0);
