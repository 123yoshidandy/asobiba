/**
 * CPU とヒント。見えない情報はない
 * 続けて引ける分をまとめた「1回の番」を単位にして読む
 * やさしい：ほとんどでたらめで、ときどきゴールに近づく線。ふつう：自分の番の引き方だけを比べ、迷いがある
 * つよい：相手の番の返しまで読む（局面の数で打ち切る）
 */

import { marksOf, legalCommands } from './rules.js';
import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

const WIN = 1e6;
const FAR = 12;
export const CPU_STYLES = {
    easy: { greedy: 0.12 },
    normal: { noise: 130, blunder: 0.1, plans: 40, nodes: 600 },
    strong: { plans: 500, nodes: 6000, width: 40, replies: 90, replyNodes: 700 }
};

// 読みで使う盤（線の印と、点に来ている線の数）
function boardOf(state) {
    const { field, used, touched } = marksOf(state);
    return { field, used, touched: Uint8Array.from(touched) };
}

// p から color のゴールまでに、番が何回渡るか（続けて引ける点を通る分は 0）。0-1 の幅優先探索
function handovers(b, p, color) {
    const { field, used, touched } = b;
    const dist = new Uint8Array(field.points).fill(FAR);
    dist[p] = 0;
    let now = [p];
    let later = [];
    for (let d = 0; d < FAR; d++) {
        for (let k = 0; k < now.length; k++) {
            const u = now[k];
            if (dist[u] < d) continue;
            for (const { to, edge } of field.next[u]) {
                if (used[edge]) continue;
                if (field.goal[to]) {
                    if (field.goal[to] === color) return d;
                    continue;
                }
                const cost = d + (field.wall[to] || touched[to] ? 0 : 1);
                if (cost >= dist[to]) continue;
                dist[to] = cost;
                (cost === d ? now : later).push(to);
            }
        }
        if (!later.length) break;
        now = later;
        later = [];
    }
    return FAR;
}

// p から mover が引く番のときの点（mover から見た点）
function evaluate(b, p, mover) {
    const mine = handovers(b, p, mover);
    if (mine === 0) return WIN / 2;
    const theirs = handovers(b, p, 3 - mover);
    const y = b.field.yOf(p);
    const advance = mover === 1 ? b.field.h - y : y;
    let open = 0;
    for (const { edge } of b.field.next[p]) if (!b.used[edge]) open++;
    return (theirs - mine) * 100 + advance * 14 + open * 3;
}

/**
 * 1回の番の引き方を並べる。visit({ path, end, result }) の result は、勝ち 1・負け -1・相手の番になる 0
 * visit が true を返したら打ち切る
 */
function turns(b, start, color, limits, visit) {
    const { field, used, touched } = b;
    const path = [];
    const seen = new Set();
    let found = 0;
    let stop = false;
    let hash = 0;
    const emit = (end, result) => {
        found++;
        if (visit({ path, end, result }) || found >= limits.plans) stop = true;
    };
    const walk = (p) => {
        const links = field.next[p];
        // 相手のゴールに近い向きから試す
        const order = color === 1 ? links : [...links].reverse();
        for (const { to, edge } of order) {
            if (stop) return;
            if (used[edge]) continue;
            const again = !field.goal[to] && (field.wall[to] || touched[to]);
            used[edge] = 1;
            const wasFrom = touched[p];
            const wasTo = touched[to];
            touched[p] = 1;
            touched[to] = 1;
            const code = Math.imul(edge + 1, 2654435761) | 0;
            hash ^= code;
            path.push(to);
            limits.nodes--;
            if (field.goal[to]) emit(to, field.goal[to] === color ? 1 : -1);
            else {
                const key = `${to},${hash}`;
                if (!seen.has(key)) {
                    seen.add(key);
                    if (!field.next[to].some(n => !used[n.edge])) emit(to, again ? -1 : 1);
                    else if (!again) emit(to, 0);
                    else if (limits.nodes > 0) walk(to);
                }
            }
            path.pop();
            hash ^= code;
            used[edge] = 0;
            touched[p] = wasFrom;
            touched[to] = wasTo;
        }
        if (limits.nodes <= 0 && found) stop = true;
    };
    walk(start);
}

// 自分の番の引き方を、点の高い順に。勝てる引き方が見つかれば、それだけ
function plansOf(b, start, color, style, noise) {
    const list = [];
    turns(b, start, color, { plans: style.plans, nodes: style.nodes }, ({ path, end, result }) => {
        const value = result === 1 ? WIN : result === -1 ? -WIN : -evaluate(b, end, 3 - color) + noise(end);
        const edges = result === 0 ? pathEdges(b.field, start, path) : null;
        list.push({ path: path.slice(), end, result, value, edges });
        return result === 1;
    });
    return list.sort((x, y) => y.value - x.value);
}

function pathEdges(field, start, path) {
    let from = start;
    return path.map((to) => {
        const { edge } = field.next[from].find(n => n.to === to);
        const item = { from, to, edge };
        from = to;
        return item;
    });
}

// 相手の返しのうち、いちばん困る値（自分から見た点）。alpha 以下になったら打ち切る
function replyValue(b, plan, color, style, alpha) {
    const saved = plan.edges.map(({ from, to, edge }) => {
        const before = [from, b.touched[from], to, b.touched[to], edge];
        b.used[edge] = 1;
        b.touched[from] = 1;
        b.touched[to] = 1;
        return before;
    });
    let worst = Infinity;
    turns(b, plan.end, 3 - color, { plans: style.replies, nodes: style.replyNodes }, ({ end, result }) => {
        const value = result === 1 ? -WIN : result === -1 ? WIN : evaluate(b, end, color);
        if (value < worst) worst = value;
        return worst <= alpha;
    });
    for (let i = saved.length - 1; i >= 0; i--) {
        const [from, wasFrom, to, wasTo, edge] = saved[i];
        b.used[edge] = 0;
        b.touched[to] = wasTo;
        b.touched[from] = wasFrom;
    }
    return worst === Infinity ? plan.value : worst;
}

export function chooseCommand(state, level, seed = 0) {
    const legal = legalCommands(state);
    if (legal.length < 2) return legal[0] ?? null;
    const style = CPU_STYLES[normalizeLevel(level)];
    const random = createRandom(seed);
    const color = state.turn;
    const b = boardOf(state);
    const any = () => legal[Math.floor(random() * legal.length)];
    const line = (to) => ({ type: 'line', to });
    if (style.greedy !== undefined) {
        const win = legal.find(c => b.field.goal[c.to] === color);
        if (win && random() < 0.6) return win;
        if (random() >= style.greedy) return any();
        return line(plansOf(b, state.ball, color, { plans: 1e9, nodes: 40 }, () => random())[0]?.path[0] ?? any().to);
    }
    if (style.blunder && random() < style.blunder) return any();
    const noise = style.noise ? (end) => createRandom(state.lines.length * 977 + end)() * style.noise : () => 0;
    const plans = plansOf(b, state.ball, color, style, noise);
    if (!plans.length) return legal[0];
    if (!style.width || plans[0].value >= WIN) return line(plans[0].path[0]);
    let best = plans[0];
    let bestValue = -Infinity;
    for (const plan of plans.slice(0, style.width)) {
        const value = plan.result === 0 ? replyValue(b, plan, color, style, bestValue) : plan.value;
        if (value > bestValue) {
            bestValue = value;
            best = plan;
        }
    }
    return line(best.path[0]);
}

const seedOf = (game) => (game.ply + 1) * 2654435761 + game.current * 97 + game.state.ball;

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current].isCPU;

export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const chosen = chooseCommand(game.state, game.players[seat].cpuLevel, seedOf(game)) ?? game.legal()[0];
    return game.applyCommand(seat, chosen) || game.applyCommand(seat, game.legal()[0]);
}

export function suggest(game, seat) {
    if (game.isOver() || seat !== game.current) return null;
    return chooseCommand(game.state, 'strong', seedOf(game));
}
