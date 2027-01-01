/**
 * CPU の手を決める（DOM に依存しない）
 * - サントリーニには隠す情報がないので、盤の状態をそのまま読む
 * - 4人のチーム戦は、盤の上では2人戦と同じ（state の番号はチーム）なので、2人戦の読みをそのまま使う
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 手番を、操作の列（動く→建てる、神の力の追加の操作を含む）として数え上げ、同じ結果になる列は1つにまとめる
 * - 局面の値打ち＝自分の職人の良さ − 相手（3人では一番良い相手）の職人の良さ
 *   職人の良さ：段の高さ・上れる先・2段にいて隣に3段がある（次に勝てる）・中央への近さ
 * - ふつう：相手（3人では次の人）の応手まで読む
 * - つよい：ふつうと同じ読みで、揺れをなくし、応手の枝を広く読む
 * - やさしい：通る操作からほぼ無作為に選ぶ（1手ごとに15%だけ、ふつうの手）
 * - ふつうには見落としがある（ときどき応手を読まず、次の人がすぐ勝てない番から無作為に選ぶ。ヒントは見落とさない）
 * - ふつう・つよいは、すぐ勝てる手は見逃さない
 * - 神のドラフトは、強さの目安（GOD_STRENGTH）が高い神を選ぶ（やさしいは無作為）
 * - 置く番は、1人ずつ、中央に近く相手に近いマスを選ぶ
 * - 打ち切りは時間ではなく、調べる局面の数（NODE_LIMIT。自分の番と応手の読みの合計）で決める（端末の速さで手が変わらないように）。
 *   時間（TIME_LIMIT_MS）は長めの安全弁だけ
 */

import { legalSteps, safeSteps, applyStep, NEIGHBORS, ownerAt, xOf, yOf, stepKey } from './rules.js';
import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { random: true, sensible: 0.15 }, // 通る手からほぼ無作為に選ぶ。sensible の確率でだけ、ふつうの手
    // slip：相手の応手を読まずに、通る番から無作為に選ぶ割合。次の人がすぐ勝てる番は避ける
    normal: { depth: 2, noise: 0.4, sloppy: 0, slip: 0.65 },
    strong: { depth: 2, noise: 0, sloppy: 0, replyNodes: 300 },
    random: { random: true } // 通る手からでたらめに選ぶ（強さを測る比較用）
};

export { CPU_LEVELS };

// 旧い強さの id（保存・部屋の設定に残っているもの）を今の3段階に直す
export const normalizeLevel = createNormalizeLevel();

// 1手番で調べる局面（操作を数え上げる途中の局面）の合計の上限。手元の PC で、以前の 0.8 秒の打ち切りが読めていた数にそろえた
export const NODE_LIMIT = 20000;
// ドラフトで選ぶときの目安（大きいほど強い）
const GOD_STRENGTH = { artemis: 10, apollo: 9, minotaur: 8, pan: 7, athena: 6, hephaestus: 5, demeter: 4, atlas: 3, prometheus: 2, hermes: 1 };
// 安全弁（数秒）。端末が極端に遅いときだけ効く
export const TIME_LIMIT_MS = 5000;
const WIN = 100000;
const HEIGHT_VALUE = [0, 3, 8, 0];
const THREAT = 12;
// 1つの手番で調べる途中の局面の数の上限（ヘルメスが歩き回る場合など）。自分の番と、読む応手
const MAX_NODES = 2000;
const REPLY_NODES = 300;

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current].isCPU;

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const centrality = (c) => 2 - Math.max(Math.abs(xOf(c) - 2), Math.abs(yOf(c) - 2));

// 職人たちの良さ。threat：2段にいて、隣に上れる3段がある（次の自分の番に勝てる）
function workerValue(s, seat) {
    let v = 0;
    let anyThreat = false;
    for (const w of s.workers[seat]) {
        const h = s.height[w];
        v += HEIGHT_VALUE[h] + centrality(w) * 0.6;
        let climbs = 0;
        let threat = false;
        for (const n of NEIGHBORS[w]) {
            if (s.dome[n] || ownerAt(s, n) >= 0) continue;
            const nh = s.height[n];
            if (nh > h + 1) continue;
            v += 0.15;
            if (nh === h + 1) climbs++;
            if (h === 2 && nh === 3) threat = true;
        }
        v += Math.min(climbs, 2) * (h + 1) * 0.6;
        if (threat) {
            v += THREAT;
            anyThreat = true;
        }
    }
    return { v, threat: anyThreat };
}

const athenaBlocks = (s, seat) => s.gods.some((g, p) => p !== seat && g === 'athena' && s.alive[p] && s.athena[p]);

// 局面の値打ち（seat の側から見て）
// 次に動く人に脅しがあれば（アテナに止められていなければ）、その人はほぼ勝ち。naive（やさしい）は手番を見ない
export function evaluate(s, seat, naive = false) {
    const r = s.result;
    if (r) return r.winner === seat ? WIN : -WIN;
    if (!s.alive[seat]) return -WIN;
    const mover = s.phase === 'turn' && !naive ? s.current : -1;
    let rival = -Infinity;
    let mine = 0;
    for (let q = 0; q < s.players; q++) {
        if (!s.alive[q]) continue;
        const { v, threat } = workerValue(s, q);
        const value = threat && q === mover && !athenaBlocks(s, q) ? v + WIN / 20 : v;
        if (q === seat) mine = value;
        else rival = Math.max(rival, value);
    }
    return mine - rival;
}

const stateKey = (s) => `${s.current}|${s.workers.map(w => w.slice().sort((a, b) => a - b).join(',')).join('/')}|${s.height.join('')}|${s.dome.map(Number).join('')}|${s.alive.map(Number).join('')}|${s.athena.map(Number).join('')}`;

class TimeUp extends Error {}

// 調べた局面を1つ数える。上限か安全弁の時間を超えたら true
function tick(ctx) {
    ctx.nodes++;
    return ctx.nodes > ctx.nodeLimit || ((ctx.nodes & 31) === 0 && Date.now() > ctx.deadline);
}

// 今の手番の人の、手番の終わりまでの操作の列を数え上げる。[{ steps, state }]
// ctx：{ nodes, nodeLimit, deadline }。1手番の読み全体で、調べた局面の数と時間を数える（渡さなければ、数えない）
export function enumerateTurns(state, { ctx = null, maxNodes = MAX_NODES } = {}) {
    const seat = state.current;
    const leaves = new Map();
    const seen = new Set();
    let nodes = 0;
    // 幅優先で進める（ヘルメスは同じ段を何マスでも歩けるので、再帰にすると深くなりすぎる。短い列が先に見つかる）
    const queue = [{ s: state, steps: [] }];
    for (let head = 0; head < queue.length && nodes < maxNodes; head++) {
        const { s, steps } = queue[head];
        ++nodes;
        if (ctx && tick(ctx)) throw new TimeUp();
        for (const step of safeSteps(s)) {
            const next = applyStep(s, step);
            const list = [...steps, step];
            if (next.result || next.current !== seat || next.phase !== s.phase) {
                const key = stateKey(next);
                if (!leaves.has(key)) leaves.set(key, { steps: list, state: next });
                continue;
            }
            const key = `${stateKey(next)}|${JSON.stringify(next.turn)}`;
            if (seen.has(key)) continue;
            seen.add(key);
            queue.push({ s: next, steps: list });
        }
    }
    return [...leaves.values()];
}

// 置く番：中央に近く、相手の職人に近いマスを選ぶ
function choosePlacement(game, random, profile) {
    const s = game.state;
    const seat = s.current;
    const others = s.workers.flatMap((w, p) => p === seat ? [] : w);
    const scored = legalSteps(s).map(step => {
        const c = step.to;
        let v = centrality(c) * 2;
        for (const o of others) v -= Math.max(Math.abs(xOf(c) - xOf(o)), Math.abs(yOf(c) - yOf(o))) * 0.4;
        // 自分の職人どうしは、少し離す
        for (const m of s.workers[seat]) if (Math.max(Math.abs(xOf(c) - xOf(m)), Math.abs(yOf(c) - yOf(m))) < 2) v -= 1;
        return { step, v: v + (random() - 0.5) * (profile.noise ?? 0) };
    }).sort((a, b) => b.v - a.v);
    return [scored[0].step];
}

// 見落とした番：無作為に選ぶ。次の人がすぐ勝てる番は避ける
function oversight(turns, seat, random) {
    const losing = ({ state }) => {
        if (state.result) return state.result.winner !== seat;
        if (state.phase !== 'turn') return false;
        return enumerateTurns(state, { maxNodes: REPLY_NODES }).some(t => t.state.result?.winner === state.current);
    };
    const rest = [...turns];
    while (rest.length) {
        const [picked] = rest.splice(Math.floor(random() * rest.length), 1);
        if (!losing(picked)) return picked;
    }
    return turns[0];
}

// 手番の操作の列を選ぶ
export function chooseCpuTurn(game, seat = game.current, profile = PROFILES.normal, { nodeLimit = NODE_LIMIT, deadline = Date.now() + TIME_LIMIT_MS, stats = null } = {}) {
    const s = game.state;
    if (game.isOver() || game.current !== seat) return [];
    const random = cpuRandom(game, seat);
    if (profile.random) {
        if (profile.sensible === undefined || random() >= profile.sensible) {
            const steps = safeSteps(game.state, game.legalSteps());
            return [steps[Math.floor(random() * steps.length)]];
        }
        profile = { ...PROFILES.normal, slip: 0 };
    }
    if (s.phase === 'draft') {
        // ゆれは、ふつうだけ（隣の順位と入れ替わる程度）
        const scored = legalSteps(s).map(step => ({ step, v: GOD_STRENGTH[step.god] + random() * 3 * (profile.noise ?? 0) }));
        return [scored.sort((a, b) => b.v - a.v)[0].step];
    }
    if (s.phase === 'place') return choosePlacement(game, random, profile);
    const ctx = { nodes: 0, nodeLimit, deadline };
    try {
        return chooseWithin(game, s.current, profile, random, ctx);
    } finally {
        if (stats) stats.nodes = ctx.nodes;
    }
}

function chooseWithin(game, seat, profile, random, ctx) {
    const s = game.state;
    let turns;
    try {
        turns = enumerateTurns(s, { ctx });
    } catch (error) {
        if (!(error instanceof TimeUp)) throw error;
        turns = [];
    }
    if (turns.length === 0) return [game.legalSteps()[0]];
    const winning = turns.find(t => t.state.result?.winner === seat);
    if (winning) return winning.steps;
    // 見落とし。すぐ勝てる番は、上で必ず選んでいる
    if (profile.slip && random() < profile.slip) return oversight(turns, seat, random).steps;
    let scored = turns.map(t => ({ ...t, score: evaluate(t.state, seat, !!profile.naive) }));
    if ((profile.depth ?? 2) >= 2) scored = readReplies(scored, seat, ctx, profile.replyNodes ?? REPLY_NODES);
    const noisy = scored
        .map(x => ({ ...x, score: x.score + (random() - 0.5) * 2 * (profile.noise ?? 0) }))
        .sort((a, b) => b.score - a.score);
    if (random() < (profile.sloppy ?? 0)) {
        const top = noisy.filter(x => x.score > -WIN / 2).slice(0, 3);
        if (top.length) return top[Math.floor(random() * top.length)].steps;
    }
    return noisy[0].steps;
}

// 次の手番の人の応手を読む。その人は、自分から見た値打ちが一番高い手を選ぶとみなす
// 2人なら、相手の一番良い手は自分の一番悪い手なので、自分の値打ちの最小で枝刈りする
function readReplies(scored, seat, ctx, replyNodes = REPLY_NODES) {
    scored.sort((a, b) => b.score - a.score);
    const out = [];
    let best = -Infinity;
    try {
        for (const item of scored) {
            if (ctx.nodes > ctx.nodeLimit || Date.now() > ctx.deadline) throw new TimeUp();
            const s = item.state;
            if (s.result || s.phase !== 'turn') {
                out.push(item);
                continue;
            }
            const q = s.current;
            const twoPlayers = s.alive.filter(Boolean).length === 2;
            let mine = Infinity;
            let theirsBest = -Infinity;
            for (const reply of enumerateTurns(s, { ctx, maxNodes: replyNodes })) {
                const after = reply.state;
                const m = evaluate(after, seat);
                if (twoPlayers) {
                    if (m < mine) mine = m;
                    if (mine <= best) break; // これより良くならない
                } else {
                    const t = evaluate(after, q);
                    if (t > theirsBest || (t === theirsBest && m < mine)) {
                        theirsBest = t;
                        mine = m;
                    }
                }
            }
            // 3人では、次の人が2つ先の人の勝ち筋をふさぐとは限らないので、2つ先の人に脅しを残す手は下げる
            if (!twoPlayers) {
                for (let r = 0; r < s.players; r++) {
                    if (r !== seat && r !== q && s.alive[r] && workerValue(s, r).threat && !athenaBlocks(s, r)) mine -= WIN / 40;
                }
            }
            const score = mine === Infinity ? item.score : mine;
            if (score > best) best = score;
            out.push({ ...item, score });
        }
        return out;
    } catch (error) {
        if (!(error instanceof TimeUp)) throw error;
        // 読めなかった手は、1手の値から割り引いて比べる
        const done = new Set(out.map(x => x.steps));
        return out.concat(scored.filter(x => !done.has(x.steps)).map(x => ({ ...x, score: x.score - 20 })));
    }
}

// CPU の手番を最後まで進める（オンライン対戦・CPU 同士の対戦用）。選んだ列が通らなければ、通る操作を順に試す
// 人の席のおすすめの1歩（ヒント）。CPU（既定はふつう）が考えた番の最初の1歩。画面に出すだけで、記録には入れない
// profile は、テストで読みを浅くして速く回すためのもの（画面では渡さない）
export function suggest(game, seat, profile = { ...PROFILES.normal, slip: 0 }) {
    if (game.isOver() || seat !== game.current) return null;
    return chooseCpuTurn(game, seat, profile)[0] ?? game.legalSteps()[0] ?? null;
}

export function runCpuStep(game, seat = game.current, profile = PROFILES.normal) {
    if (game.isOver() || seat !== game.current) return false;
    let plan = [];
    try {
        plan = chooseCpuTurn(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    let progressed = false;
    for (const step of plan) {
        if (game.current !== seat || !game.applyCommand(seat, step)) break;
        progressed = true;
    }
    if (!progressed) {
        const first = game.legalSteps()[0];
        progressed = !!first && game.applyCommand(seat, first);
    }
    // 番の途中で止まったら、建てる・終える操作を優先して番を終える
    const midTurn = () => {
        const t = game.state.turn;
        return game.state.phase === 'turn' && (t.moves > 0 || t.builds > 0 || t.prebuilt);
    };
    let guard = 0;
    while (!game.isOver() && game.current === seat && midTurn() && guard++ < 20) {
        const steps = game.legalSteps();
        const step = steps.find(a => a.type === 'build') ?? steps.find(a => a.type === 'end') ?? steps[0];
        if (!step || !game.applyCommand(seat, step)) break;
    }
    return progressed;
}

export const sameStep = (a, b) => stepKey(a) === stepKey(b);
