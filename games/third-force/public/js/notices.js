/**
 * エディタの知らせ：動かない行と、効かない設定を言葉にする（DOM は使わない。戦術は変えない）
 * 出すのは、rules.js の評価から必ずそうなると言えるものだけ
 */

import { ARMS, ARM_TYPES, HEIGHT, OVERLAP, MAX_TICKS, TICKS_PER_SECOND, START_LIFE } from './arms.js';

const END_SECONDS = Math.floor(MAX_TICKS / TICKS_PER_SECOND);

const onlyAlways = (line) => line.when.every((c) => c.k === 'always');

// 1つの条件が、それだけで成り立たないか
function never(c) {
    if (c.k === 'time' && c.op === 'ge' && c.n > END_SECONDS) return `対戦は${END_SECONDS}秒で終わるので動きません`;
    if (c.k === 'time' && c.op === 'lt' && c.n === 0) return '開始0秒より前はないので動きません';
    if (c.k === 'money' && c.op === 'lt' && c.n === 0) return 'お金は0より少なくならないので動きません';
    if (c.k === 'life') {
        if (c.who !== 'diff' && c.op === 'le' && c.n <= 0) return '体力が0になると終わるので動きません';
        if (c.who === 'diff' && (c.op === 'ge' ? c.n >= START_LIFE : c.n <= -START_LIFE)) return '体力の差はそこまで開かないので動きません';
    }
    return null;
}

// 2つの条件（同じ量の「以上」と「未満・以下」）が、同時には成り立たないか
function clash(a, b) {
    if (a.k !== b.k || !['money', 'time', 'life', 'count'].includes(a.k) || a.who !== b.who || a.cls !== b.cls) return false;
    const [low, high] = a.op === 'ge' ? [a, b] : [b, a];
    if (low.op !== 'ge' || high.op === 'ge') return false;
    return high.op === 'lt' ? low.n >= high.n : low.n > high.n;
}

// 「対象の高さの敵」は、先にある「脅威」が決めた対象を見る
function nearNotice(line) {
    for (let i = 0; i < line.when.length; i++) {
        const c = line.when[i];
        if (c.k !== 'near') continue;
        const threat = line.when.slice(0, i).find((w) => w.k === 'threat');
        if (!threat) return line.when.some((w) => w.k === 'threat') ? '「脅威」を先に置くと動きます' : '「脅威」の条件がないので動きません';
        // 対象そのものも「対象の高さの敵」に入る
        const arm = ARMS[threat.cls];
        const self = arm && (c.cls === threat.cls || (c.cls === 'antiAir' && arm.vsAir) || (c.cls === 'antiGround' && arm.vsEarth));
        if (self && !c.has) return '対象の敵そのものが当てはまるので動きません';
    }
    return null;
}

const formationCost = (formation) => formation.reduce((sum, e) => sum + ARMS[e.type].cost, 0);
const cheapest = Math.min(...ARM_TYPES.map((t) => ARMS[t].cost));

// 1行の中身だけで分かる知らせ
function ownNotices(line, tactic) {
    const out = [];
    const dead = line.when.map(never).find(Boolean) ?? nearNotice(line)
        ?? (line.when.length === 2 && clash(line.when[0], line.when[1]) ? '2つの条件が同時に成り立たないので動きません' : null);
    if (dead) out.push(dead);
    else {
        const act = line.act;
        const cost = act.k === 'spawn' ? (act.unit === 'random' ? cheapest : ARMS[act.unit].cost)
            : act.k === 'formation' ? formationCost(tactic.formations[act.i] ?? []) : 0;
        if (cost > 0 && line.when.some((c) => c.k === 'money' && c.op === 'lt' && c.n <= cost)) out.push('お金が足りない条件なので、出撃しません');
    }
    if (line.when.some((c) => c.k === 'time' && c.op === 'lt' && c.n > END_SECONDS)) out.push(`対戦は${END_SECONDS}秒で終わるので、この時間の条件は効きません`);
    if (line.act.k === 'spawn' && line.act.at === 'target' && !line.when.some((c) => c.k === 'threat')) out.push('「脅威」がないので、中の高さに出ます');
    return out;
}

/** 行ごとの知らせの列（tactic.rules と同じ並び）。切ってある行には出さない */
export function lineNotices(tactic) {
    let stop = -1; // 「いつでも → ためる」の行。これより下は見られない
    return tactic.rules.map((line, i) => {
        if (!line.on) return [];
        if (stop >= 0) return [`${stop + 1}行目でいつもためるので動きません`];
        if (line.act.k === 'save' && onlyAlways(line)) stop = i;
        return ownNotices(line, tactic);
    });
}

/** 編成の兵器ごとに、先の兵器と近くて出撃しないか（盤が空いているとき） */
export function blockedMembers(formation) {
    const placed = [];
    return formation.map((m) => {
        const blocked = placed.some((y) => Math.abs(y - m.y) <= OVERLAP);
        if (!blocked) placed.push(m.y);
        return blocked;
    });
}

/** 編成に足す兵器の高さ。最後の兵器の下から空きを探し、なければ上。空きがなければ null */
export function freeHeight(formation) {
    const free = (y) => formation.every((m) => Math.abs(m.y - y) > OVERLAP);
    const from = (formation.at(-1)?.y ?? 30) + 10;
    const tens = Array.from({ length: HEIGHT / 10 + 1 }, (_, i) => i * 10);
    const all = Array.from({ length: HEIGHT + 1 }, (_, i) => i);
    for (const list of [tens, all]) {
        const found = list.find((y) => y >= from && free(y)) ?? list.find(free);
        if (found !== undefined) return found;
    }
    return null;
}
