/**
 * CPU（ヒントと同じ関数で手を選ぶ）
 * - 英雄の番：残りのアクションの並びをビーム探索で試し、盤面の評価が一番高い並びの先頭を打つ。良くならなければ手番を終える
 * - 評価には、次の怪物の番の見込み（残りの怪物カードを1枚ずつ当てはめた、恐怖とアイテムの損の平均）を入れる
 * - 怪物の番の選択：標的は、恐怖が上がりにくくアイテムを失いにくい相手。防御は、いちばん要らないアイテムを捨てて必ず防ぐ
 * - 特典：夜更かし・差し入れ・探し物はすぐ使う。夜明けは、手番を終えるときに次の怪物の番の見込みが重ければ使う
 * 見てよい情報だけを使い（袋・山札の並びは見ない）、ゲームの乱数は使わない。同じ状態なら同じ手を打つ
 */

import {
    LOCATIONS, NEIGHBORS, DIST, stepToward, ITEMS, COLORS, MONSTER, MONSTER_CARDS, VILLAGERS, PERK_CARDS, LOCATION_COUNT, TERROR_MAX
} from './data.js';
import Game from './game.js';

// 読みの幅と深さ（時間ではなく数で打ち切る）
const BEAM = 16;
const MAX_DEPTH = 7;
// 評価の重み。持っているアイテムと、目的への近さの釣り合いが崩れると、抱え込んで進まなくなる
const RISK_WEIGHT = 160;      // 次の怪物の番の見込み
const PROGRESS_WEIGHT = 1.4;  // 目的の進み
const REACH_WEIGHT = 0.8;     // 目的に手が届く近さ
const HELD_WEIGHT = 8;        // 要る色のアイテムを持っていること（強さ1あたり）

// ---- 目的に要るもの ----

// 残っている要りもの：{ color（null はどの色でも）, total, loc, monster, kind（task・defeat・evidence）, active（今進められるか） }
export function requirements(g) {
    const reqs = [];
    g.monsters.forEach((m, i) => {
        if (m.defeated) return;
        const def = MONSTER[m.key];
        const done = g.taskDone(m);
        switch (m.key) {
            case 'vampire':
                def.coffins.forEach((l, k) => { if (!m.task[k]) reqs.push({ color: 'red', total: def.need.total, loc: l, monster: i, kind: 'task', active: true }); });
                break;
            case 'mummy':
                COLORS.forEach((c, k) => { if (!m.task[k]) reqs.push({ color: c, total: def.need.total, loc: def.at, monster: i, kind: 'task', active: true }); });
                break;
            case 'invisible': {
                const left = 5 - m.task.length;
                if (left > 0) reqs.push({ color: null, total: left, loc: def.at, monster: i, kind: 'evidence', active: true, used: m.task });
                break;
            }
            default: {
                const left = def.steps - m.task;
                for (let k = 0; k < left; k++) reqs.push({ color: def.need.color, total: def.need.total, loc: def.at, monster: i, kind: 'task', active: k === 0 });
            }
        }
        reqs.push({ color: def.defeat.color, total: def.defeat.total, loc: m.loc, monster: i, kind: 'defeat', active: done });
    });
    return reqs;
}

// 色ごとに、残りの目的に要る強さの合計
function demandOf(reqs) {
    const d = { red: 0, blue: 0, yellow: 0 };
    reqs.forEach(r => { if (r.color) d[r.color] += r.total; });
    return d;
}

// 合計が need 以上になる、強さの合計がいちばん小さい組（なければ null）。ids は同じ色のアイテム
export function minimalSet(ids, need) {
    if (need <= 0) return [];
    const sorted = [...ids].sort((a, b) => ITEMS[a].strength - ITEMS[b].strength || a - b);
    const cap = need + 6;
    let best = new Map([[0, []]]);
    for (const id of sorted) {
        const next = new Map(best);
        for (const [s, set] of best) {
            const t = Math.min(cap, s + ITEMS[id].strength);
            const cand = [...set, id];
            const cur = next.get(t);
            if (!cur || cand.length < cur.length) next.set(t, cand);
        }
        best = next;
    }
    for (let s = need; s <= cap; s++) if (best.has(s)) return best.get(s);
    return null;
}

const strengthOf = (ids) => ids.reduce((s, id) => s + ITEMS[id].strength, 0);
const ofColor = (items, color) => items.filter(id => ITEMS[id].color === color);

// ---- 次の怪物の番の見込み ----
// 怪物カードの中身と、めくられたカード（捨て札）は公開情報。残りのカードを1枚ずつ当てはめる（並びは見ない）

// ダイス n 個の命中数の分布（p は1個が命中になる確率）
function hitDist(n, p) {
    let d = [1];
    for (let k = 0; k < n; k++) {
        const next = new Array(d.length + 1).fill(0);
        d.forEach((v, h) => { next[h] += v * (1 - p); next[h + 1] += v * p; });
        d = next;
    }
    return d;
}
const DISTS = [0, 1, 2, 3].map(n => [hitDist(n, 1 / 3), hitDist(n, 1 / 2)]);

// 襲われた相手ごとの見込み：{ terror（恐怖が上がる確率）, items（捨てるアイテムの数の期待値） }
export function strikeOdds(dice, golem, items) {
    const d = DISTS[dice][golem ? 1 : 0];
    let terror = 0, loss = 0;
    for (let h = 1; h < d.length; h++) {
        if (items === null || items < h) terror += d[h];
        else loss += d[h] * h;
    }
    return { terror, items: loss };
}

const ITEM_COST = 0.12;   // アイテム1つを捨てる重さ（恐怖1つを1とする）
const oddsCost = (o) => o.terror + o.items * ITEM_COST;

// カード1枚ぶんの怪物の番で、増える恐怖とアイテムの損の見込み
function cardCost(g, card) {
    const locs = g.monsters.map(m => (m.defeated ? null : m.loc));
    const villagers = [...g.villagers];
    let frenzy = g.frenzy;
    const nearest = (from) => {
        let l = -1, best = Infinity, hero = false;
        g.players.forEach(p => {
            const d = DIST[from][p.loc];
            if (d < best || (d === best && (!hero || p.loc < l))) { best = d; l = p.loc; hero = true; }
        });
        villagers.forEach(at => {
            if (at === null) return;
            const d = DIST[from][at];
            if (d < best || (d === best && !hero && at < l)) { best = d; l = at; hero = false; }
        });
        return l;
    };
    const walk = (i, steps) => {
        const to = nearest(locs[i]);
        for (let k = 0; k < steps && locs[i] !== to; k++) locs[i] = stepToward(locs[i], to);
    };
    const put = (v, at) => { if (villagers[v] === null && VILLAGERS[v].home !== at) villagers[v] = at; };
    const ev = card.event;
    const target = ev.monster ? g.monsters.findIndex((m, i) => m.key === ev.monster && locs[i] !== null) : -1;
    if (ev.type === 'villager') put(ev.villager, ev.at);
    else if (ev.type === 'frenzy') {
        for (let k = 1; k <= locs.length; k++) {
            const i = (Math.max(frenzy, 0) + k) % locs.length;
            if (locs[i] !== null) { frenzy = i; break; }
        }
    } else if (target >= 0 && ev.type === 'hunt') walk(target, ev.steps);
    else if (target >= 0 && ev.type === 'call') put(ev.villager, locs[target]);
    let cost = 0;
    card.strike.icons.forEach(icon => {
        const i = icon === 'frenzy' ? frenzy : g.monsters.findIndex(m => m.key === icon);
        if (i < 0 || locs[i] === null) return;
        walk(i, card.strike.steps);
        const at = locs[i];
        const key = g.monsters[i].key;
        const dice = card.strike.dice;
        let worst = null;
        g.players.forEach(p => {
            if (p.loc !== at) return;
            const c = oddsCost(strikeOdds(dice, key === 'golem', p.items.length));
            if (worst === null || c < worst) worst = c;
        });
        villagers.forEach(l => {
            if (l !== at) return;
            // 村人は倒れると、恐怖に加えて特典ももらえなくなる
            const c = strikeOdds(dice, key === 'golem', null).terror * 1.25;
            if (worst === null || c < worst) worst = c;
        });
        if (worst === null) return;
        cost += worst;
        if (key === 'werewolf') cost += dice / 6;
    });
    return cost;
}

// 残りの怪物カードで平均した、次の怪物の番の見込みの損
export function forecast(g) {
    if (g.skipMonster) return 0;
    const used = new Set(g.cardsUsed);
    let sum = 0, n = 0;
    MONSTER_CARDS.forEach(card => {
        if (used.has(card.id)) return;
        sum += cardCost(g, card);
        n++;
    });
    return n ? sum / n : 0;
}

// ---- 盤面の評価（チーム全体。大きいほど良い） ----

export function evaluate(g) {
    if (g.result) return g.result.won ? 1e6 : -1e6;
    let score = 0;
    const reqs = requirements(g);
    const demand = demandOf(reqs);

    // 進み具合
    g.monsters.forEach(m => {
        if (m.defeated) score += 1000;
        else score += Game.taskProgress(m) * (m.key === 'invisible' ? 90 : 160) * PROGRESS_WEIGHT;
    });
    score -= g.terror * 120;
    // 恐怖が限界に近いほど、次の怪物の番を重く見る
    score -= forecast(g) * RISK_WEIGHT * (1 + 2 * g.terror / TERROR_MAX);

    // 持っているアイテム：要る色は強さの分、要らない分は少しだけ（防御に使える）
    const held = { red: 0, blue: 0, yellow: 0 };
    g.players.forEach(p => p.items.forEach(id => { held[ITEMS[id].color] += ITEMS[id].strength; }));
    COLORS.forEach(c => { score += Math.min(held[c], demand[c] + 3) * HELD_WEIGHT + Math.max(0, held[c] - demand[c] - 3) * 0.6; });

    // 今進められる目的：揃えた英雄が近いほど高い
    reqs.forEach(r => {
        if (!r.active) return;
        let best = 0;
        g.players.forEach(p => {
            const d = DIST[p.loc][r.loc];
            let v;
            if (r.kind === 'evidence') {
                const froms = new Set();
                p.items.forEach(id => { if (!r.used.includes(ITEMS[id].at)) froms.add(ITEMS[id].at); });
                v = Math.min(froms.size, r.total) * 18 - d * 5 * Math.min(1, froms.size);
            } else {
                const own = strengthOf(ofColor(p.items, r.color)) + (p.hero === 'scientist' ? 1 : 0);
                v = own >= r.total ? 90 - d * 11 : 45 * own / r.total - d * 2;
            }
            if (v > best) best = v;
        });
        score += best * REACH_WEIGHT;
    });

    // 村に置かれたアイテム：要る色のものに、近い英雄がいるほど高い
    for (let l = 0; l < LOCATION_COUNT; l++) {
        if (!g.board[l].length) continue;
        let near = Infinity;
        g.players.forEach(p => { near = Math.min(near, DIST[p.loc][l]); });
        const worth = g.board[l].reduce((s, id) => s + (held[ITEMS[id].color] < demand[ITEMS[id].color] + 3 ? ITEMS[id].strength : 0.5), 0);
        score += worth * 1.6 / (1 + near);
    }

    // 村人：家から遠いほど、怪物に近いほど低い。送り届けて得た特典は高い
    g.villagers.forEach((l, v) => {
        if (l === null) return;
        score -= 25 + DIST[l][VILLAGERS[v].home] * 7;
        let near = Infinity;
        g.players.forEach(p => { near = Math.min(near, DIST[p.loc][l]); });
        score -= near * 2;
    });
    g.players.forEach(p => { score += p.perks.length * 30; });

    return score;
}

// ---- 手の候補 ----

export function candidateActions(g, seat) {
    const p = g.players[seat];
    const list = [];
    const canAct = g.actionsLeft > 0;
    if (canAct) {
        // 移動（家に近づく村人は連れて行く）
        NEIGHBORS[p.loc].forEach(to => {
            list.push({ type: 'move', to });
            const vs = g.villagersAt(p.loc).filter(v => DIST[to][VILLAGERS[v].home] < DIST[p.loc][VILLAGERS[v].home]);
            if (vs.length) list.push({ type: 'move', to, villagers: vs });
        });
        // 拾う
        if (g.board[p.loc].length) list.push({ type: 'pickup' });
        if (p.hero === 'archaeologist') NEIGHBORS[p.loc].forEach(n => { if (g.board[n].length) list.push({ type: 'pickup', from: n }); });
        // 共有：同じ地点の英雄と、色ごとにまとめて渡す・受け取る
        g.players.forEach(q => {
            if (q.id === seat || q.loc !== p.loc) return;
            COLORS.forEach(c => {
                const give = ofColor(p.items, c);
                const take = ofColor(q.items, c);
                if (give.length) list.push({ type: 'share', with: q.id, give });
                if (take.length) list.push({ type: 'share', with: q.id, take });
            });
        });
        // 前進・退治
        g.monsters.forEach((m, i) => {
            if (m.defeated) return;
            if (!g.taskDone(m)) {
                advanceOptions(g, seat, i).forEach(items => list.push({ type: 'advance', monster: i, items }));
            } else if (m.loc === p.loc) {
                const def = MONSTER[m.key].defeat;
                const set = minimalSet(ofColor(p.items, def.color), def.total - g.bonusFor(seat));
                if (set && set.length) list.push({ type: 'defeat', monster: i, items: set });
            }
        });
        // 運び屋
        if (p.hero === 'courier') [...new Set(g.players.filter(q => q.id !== seat && q.loc !== p.loc).map(q => q.loc))].forEach(to => list.push({ type: 'special', to }));
    }
    // 案内（警部は手番に1回アクションなし）
    if (canAct || g.freeGuide(seat)) {
        g.villagersAt(p.loc).forEach(v => {
            const to = NEIGHBORS[p.loc].reduce((best, n) => (DIST[n][VILLAGERS[v].home] < DIST[best][VILLAGERS[v].home] ? n : best), p.loc);
            if (to !== p.loc) list.push({ type: 'guide', villager: v, to });
        });
        NEIGHBORS[p.loc].forEach(n => g.villagersAt(n).forEach(v => {
            if (DIST[p.loc][VILLAGERS[v].home] < DIST[n][VILLAGERS[v].home]) list.push({ type: 'guide', villager: v, to: p.loc });
        }));
    }
    // 急ぎ足（アクションを使わない）
    const hurry = p.perks.find(id => id >= 0 && PERK_CARDS[id].key === 'hurry');
    if (hurry !== undefined) {
        for (let l = 0; l < LOCATION_COUNT; l++) if (DIST[p.loc][l] === 2) list.push({ type: 'perk', card: hurry, to: l });
    }
    return list;
}

// この地点で進められる目的と、使うアイテムの組
function advanceOptions(g, seat, i) {
    const p = g.players[seat];
    const m = g.monsters[i];
    const def = MONSTER[m.key];
    const bonus = g.bonusFor(seat);
    const out = [];
    if (m.key === 'vampire') {
        const k = def.coffins.indexOf(p.loc);
        if (k >= 0 && !m.task[k]) {
            const set = minimalSet(ofColor(p.items, 'red'), def.need.total - bonus);
            if (set && set.length) out.push(set);
        }
    } else if (m.key === 'invisible') {
        if (p.loc === def.at) {
            // 出どころの違うものを、要らない順に（弱い順）
            const seen = new Set(m.task);
            const picks = [];
            [...p.items].sort((a, b) => ITEMS[a].strength - ITEMS[b].strength || a - b).forEach(id => {
                if (picks.length < 5 - m.task.length && !seen.has(ITEMS[id].at)) {
                    seen.add(ITEMS[id].at);
                    picks.push(id);
                }
            });
            if (picks.length) out.push(picks);
        }
    } else if (p.loc === def.at) {
        const colors = m.key === 'mummy' ? COLORS.filter((_, k) => !m.task[k]) : [def.need.color];
        colors.forEach(c => {
            const set = minimalSet(ofColor(p.items, c), def.need.total - bonus);
            if (set && set.length) out.push(set);
        });
    }
    return out;
}

// ---- 英雄の番 ----

function bestAction(game, seat) {
    const root = game.simClone();
    root.cardsUsed = game.cardsUsed;
    const base = evaluate(root);
    let beam = [{ g: root, first: null, score: base }];
    let best = { first: null, score: base };
    const depth = Math.min(MAX_DEPTH, Math.max(1, game.actionsLeft + 1));
    for (let d = 0; d < depth; d++) {
        const next = [];
        beam.forEach(node => {
            candidateActions(node.g, seat).forEach(command => {
                const g = node.g.simClone();
                g.result = node.g.result;
                g.cardsUsed = game.cardsUsed;
                if (!g.applyCommand(seat, command)) return;
                const score = evaluate(g);
                next.push({ g, first: node.first ?? command, score });
            });
        });
        if (!next.length) break;
        next.sort((a, b) => b.score - a.score);
        // 同じ盤面の重なりを除く
        const seen = new Set();
        beam = [];
        for (const n of next) {
            const key = n.g.players.map(p => `${p.loc}:${[...p.items].sort((a, b) => a - b)}:${p.perks.length}`).join('|') + n.g.villagers.join(',') + n.g.monsters.map(m => `${m.defeated}${m.task}`).join(';');
            if (seen.has(key)) continue;
            seen.add(key);
            beam.push(n);
            if (beam.length >= BEAM) break;
        }
        if (beam[0].score > best.score + 0.01) best = beam[0];
    }
    return best.first;
}

// 探し物で取るアイテム：要る色の、いちばん強いもの
function searchPick(game) {
    const demand = demandOf(requirements(game));
    let best = null;
    game.board.forEach(list => list.forEach(id => {
        const v = ITEMS[id].strength * (demand[ITEMS[id].color] > 0 ? 1 : 0.2);
        if (!best || v > best.v) best = { id, v };
    }));
    return best?.id ?? null;
}

// 標的と防御の選び方
function promptAnswer(game, seat) {
    const pr = game.prompt;
    if (pr.type === 'target') {
        // 恐怖が上がりにくく、アイテムを失いにくい相手を選ぶ
        const golem = game.monsters[pr.monster].key === 'golem';
        let best = null;
        pr.options.forEach((o, i) => {
            const items = o.kind === 'hero' ? game.players[o.id].items.length : null;
            const odds = strikeOdds(pr.dice, golem, items);
            const cost = o.kind === 'hero' ? oddsCost(odds) : odds.terror * 1.25;
            if (!best || cost < best.cost - 1e-9 || (cost < best.cost + 1e-9 && items > best.items)) best = { i, cost, items };
        });
        return { type: 'target', choice: best.i };
    }
    // 防御：要らない順に捨てる
    const demand = demandOf(requirements(game));
    const items = [...game.players[seat].items]
        .map(id => ({ id, v: ITEMS[id].strength * (demand[ITEMS[id].color] > 0 ? 1 : 0.3) }))
        .sort((a, b) => a.v - b.v || a.id - b.id)
        .slice(0, pr.hits)
        .map(x => x.id);
    return { type: 'defend', items };
}

// その席が今打つ手（打つ番でなければ null）。状態は変えない
export function chooseCommand(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    if (game.prompt) return promptAnswer(game, seat);
    const p = game.players[seat];
    const perk = (key) => p.perks.find(id => PERK_CARDS[id].key === key);
    const late = perk('late');
    if (late !== undefined) return { type: 'perk', card: late };
    const supply = perk('supply');
    if (supply !== undefined && game.bag.length + game.used.length > 0) return { type: 'perk', card: supply };
    const search = perk('search');
    if (search !== undefined) {
        const item = searchPick(game);
        if (item !== null) return { type: 'perk', card: search, item };
    }
    const action = bestAction(game, seat);
    if (action) return action;
    const dawn = perk('dawn');
    if (dawn !== undefined && !game.skipMonster && forecast(game) * (1 + 2 * game.terror / TERROR_MAX) >= 0.6) return { type: 'perk', card: dawn };
    return { type: 'end' };
}

// ヒント：操作する番の人にだけ返す
export const suggest = (game, seat) => chooseCommand(game, seat);

// CPU の席が操作する番か
export function isCpuTurn(game) {
    return !game.isOver() && game.actors().some(s => game.players[s].isCPU);
}

// CPU の1手（seat を省くと、操作する番の CPU）。打てたら true
export function runCpuStep(game, seat) {
    const s = seat ?? game.actors().find(a => game.players[a].isCPU);
    if (s === undefined) return false;
    const command = chooseCommand(game, s);
    if (command && game.applyCommand(s, command)) return true;
    // 思わぬ形で断られたら、いちばん単純な答えで先へ進める
    const fallback = game.prompt ? (game.prompt.type === 'target' ? { type: 'target', choice: 0 } : { type: 'defend', items: [] }) : { type: 'end' };
    return game.applyCommand(s, fallback);
}

export { LOCATIONS };
