/**
 * 打席の勝負のルール（DOM に触れない）。席0は人（先に打つ）、席1は CPU
 * 60 分の 1 秒の固定の刻みで進める。球は「届くまでの刻み」で動くので、画面の速さに左右されない
 * 場所は、ストライクの範囲を x・y とも -1〜1 にした座標（y は下が正）。命令では 100 倍の整数で受け取る
 * 操作（applyCommand）：
 *   { type: 'swing', x, y }          打撃の回に、球の飛んでいる間に1回だけ
 *   { type: 'pitch', kind, x, y }    守りの回に、球種と投げる場所
 */

import { nextRandom } from './random.js';
import { cpuPitch, cpuSwing } from './cpu-player.js';

export const FPS = 60;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const INNINGS = [3, 5];
// window：当たる刻みの幅（前後） / reach：当たる場所の半径 / pace：届くまでの時間の倍率
export const RULES = {
    easy: { window: 11, reach: 0.85, pace: 1.4 },
    normal: { window: 7.5, reach: 0.6, pace: 1.1 },
    strong: { window: 6.5, reach: 0.52, pace: 0.95 }
};
// frames：届くまでの刻み / brk：終わりで曲がる量
export const PITCHES = {
    fast: { name: '速い球', frames: 52, brk: [0, 0] },
    slow: { name: '遅い球', frames: 88, brk: [0, 0] },
    curve: { name: '曲がる球', frames: 68, brk: [0.9, -0.55] },
    drop: { name: '落ちる球', frames: 62, brk: [0, -1] }
};
export const KINDS = Object.keys(PITCHES);
export const RANGE = 1.5;           // 打撃板で指せる範囲
export const READY = 55;
export const AFTER = 12;            // 届いたあと、見送りが決まるまで

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
export const normalizeInnings = (n) => (INNINGS.includes(Number(n)) ? Number(n) : 3);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function random(state) {
    const r = nextRandom(state.rng);
    state.rng = r.state;
    return r.value;
}

export function createGame({ level = 'normal', seed = 1, innings = 3 } = {}) {
    return {
        version: 1, level: normalizeLevel(level), seed: seed >>> 0, rng: seed >>> 0, cpuRng: (seed ^ 0x2545f491) >>> 0,
        innings: normalizeInnings(innings), phase: 'play', frame: 0, sub: 'ready', wait: READY,
        inning: 1, half: 0, outs: 0, balls: 0, strikes: 0, bases: [0, 0, 0], score: [0, 0], hits: [0, 0], homers: 0,
        pitch: null, last: null, recent: [], log: []
    };
}

// 球の場所（打撃の座標）。k：0 投げた直後 〜 1 手元
export function ballPath(pitch, k) {
    const late = clamp((k - 0.45) / 0.55, 0, 1);
    const rest = 1 - late * late;
    const [bx, by] = PITCHES[pitch.kind].brk;
    const lob = pitch.kind === 'slow' ? Math.sin(Math.PI * clamp(k, 0, 1)) * 0.7 : 0;
    return { x: pitch.x + bx * rest, y: pitch.y + by * rest - lob };
}

export const flightFrames = (kind, level) => Math.round(PITCHES[kind].frames * RULES[level].pace);
export const inZone = (x, y) => Math.abs(x) <= 1 && Math.abs(y) <= 1;
export const fence = (dir) => 92 + 20 * Math.cos(dir * Math.PI / 90);
const FIELDERS = [-33, -11, 11, 33];
export const OUTFIELD = [-29, 0, 29];

/**
 * 当たりの結果。dt：手元に来た刻みからのずれ（負は早い）、ax・ay：打った場所、jitter：-1〜1 の乱数2つ
 * 戻り値：{ miss: 'early'|'late'|'place' } か { q, dir（度。左が負）, angle（度）, dist（m）, result }
 * result：foul・ground・fly・pop（ここまでアウト、foul は除く）・single・double・triple・homer
 */
export function contact({ dt, ax, ay, bx, by, level = 'normal', jitter = [0, 0] }) {
    const rule = RULES[normalizeLevel(level)];
    if (Math.abs(dt) > rule.window) return { miss: dt < 0 ? 'early' : 'late' };
    const off = Math.hypot(ax - bx, ay - by);
    if (off > rule.reach) return { miss: 'place' };
    const tq = Math.abs(dt) / rule.window;
    const q = clamp(1 - 0.5 * tq ** 1.5 - 0.45 * (off / rule.reach) ** 1.5, 0, 1);
    const dir = dt / rule.window * 52 + bx * 8 + jitter[0] * 7;
    const angle = 24 + (ay - by) / rule.reach * 45 + jitter[1] * 6;
    const speed = 0.45 + 0.55 * q;
    const lift = angle < 8 ? 0.3 : Math.max(0.2, Math.sin(2 * Math.min(angle, 80) * Math.PI / 180));
    const dist = Math.round(136 * speed ** 1.5 * lift);
    return { q, dir, angle, dist, result: judge({ q, dir, angle, dist }) };
}

function judge({ q, dir, angle, dist }) {
    if (Math.abs(dir) > 45) return 'foul';
    if (angle < 8) {
        const gap = Math.min(...FIELDERS.map(f => Math.abs(dir - f)));
        if (gap < 8 + (1 - q) * 6) return 'ground';
        return q > 0.8 && Math.abs(dir) > 39 ? 'double' : 'single';
    }
    if (angle > 52) return dist > 40 && dist < 62 && q > 0.55 ? 'single' : 'pop';
    if (dist >= fence(dir) && angle >= 17) return 'homer';
    const near = Math.min(...OUTFIELD.map(f => Math.abs(dir - f)));
    if (near < 12 && Math.abs(dist - 76) < (angle > 30 ? 24 : 11)) return 'fly';
    if (dist < 42 && angle > 24) return 'pop';
    if (dist >= fence(dir) * 0.93 && near > 10) return 'triple';
    return dist >= 78 ? 'double' : 'single';
}

export const RESULT_TEXT = {
    foul: 'ファウル', ground: 'ゴロでアウト', fly: 'フライでアウト', pop: '内野フライでアウト',
    single: 'ヒット', double: '二塁打', triple: '三塁打', homer: 'ホームラン'
};
const BASES_OF = { single: 1, double: 2, triple: 3, homer: 4 };

// 走者を進めて、入った点を返す
export function advance(bases, n) {
    let runs = 0;
    const next = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
        if (!bases[i]) continue;
        // 二塁打以上は二塁走者が、三塁打は一塁走者もかえる
        if (i + n >= 3) runs++;
        else next[i + n] = 1;
    }
    if (n >= 4) runs++;
    else next[n - 1] = 1;
    return { bases: next, runs };
}

// 四球：詰まっている走者だけが進む
export function walk(bases) {
    const [a, b, c] = bases;
    return { bases: [1, a ? 1 : b, a && b ? 1 : c], runs: a && b && c ? 1 : 0 };
}

function nextBatter(state) {
    state.balls = 0;
    state.strikes = 0;
}

function addRuns(state, runs) {
    state.score[state.half] += runs;
}

// 1球の結果を盤面に反映する
function settle(state, last, emit) {
    const side = state.half;
    let text = '';
    let runs = 0;
    if (last.type === 'hit') {
        const { result, dist } = last.ball;
        text = RESULT_TEXT[result];
        if (result === 'foul') {
            if (state.strikes < 2) state.strikes++;
        } else if (BASES_OF[result]) {
            const moved = advance(state.bases, BASES_OF[result]);
            state.bases = moved.bases;
            runs = moved.runs;
            state.hits[side]++;
            if (result === 'homer' && side === 0) state.homers++;
            nextBatter(state);
        } else {
            // 犠牲フライ
            if (result === 'fly' && dist > 68 && state.bases[2] && state.outs < 2) {
                runs = 1;
                state.bases[2] = 0;
                text = '犠牲フライ';
            }
            state.outs++;
            nextBatter(state);
        }
    } else if (last.type === 'ball') {
        state.balls++;
        text = 'ボール';
        if (state.balls >= 4) {
            const moved = walk(state.bases);
            state.bases = moved.bases;
            runs = moved.runs;
            text = 'フォアボール';
            nextBatter(state);
        }
    } else {
        state.strikes++;
        text = last.type === 'whiff' ? (last.miss === 'early' ? '空振り（早い）' : last.miss === 'late' ? '空振り（遅い）' : '空振り') : '見逃しストライク';
        if (state.strikes >= 3) {
            state.outs++;
            text = '三振';
            nextBatter(state);
        }
    }
    addRuns(state, runs);
    state.last = { ...last, text, runs, side };
    state.sub = 'result';
    state.wait = last.type === 'hit' ? 110 : 60;
    state.resultFrames = state.wait;
    emit?.({ ...state.last, type: 'result' });
    // 後攻が最後の回に勝ち越したら、そこで終わり
    if (side === 1 && state.inning >= state.innings && state.score[1] > state.score[0]) end(state, emit);
}

function end(state, emit) {
    state.phase = 'over';
    emit?.({ type: 'over' });
}

function changeSide(state, emit) {
    if (state.half === 0) {
        if (state.inning >= state.innings && state.score[1] > state.score[0]) { end(state, emit); return; }
        state.half = 1;
    } else {
        if (state.inning >= state.innings) { end(state, emit); return; }
        state.half = 0;
        state.inning++;
    }
    state.outs = 0;
    state.bases = [0, 0, 0];
    state.recent = [];
    nextBatter(state);
    state.sub = 'change';
    state.wait = 80;
    emit?.({ type: 'change', half: state.half });
}

// 投げる。x・y は投げた先（手元での場所）
function launch(state, { kind, x, y }, emit) {
    state.pitch = { kind, x, y, t: 0, T: flightFrames(kind, state.level), swung: null, plan: null };
    state.sub = 'pitch';
    state.last = null;
    // 打者が機械のとき（CPU の打席と、強さの比べの席0）は、振り方をここで決める
    if (state.half === 1 || state.auto) state.pitch.plan = cpuSwing(state, levelOf(state, state.half));
    state.recent = [...state.recent, kind].slice(-3);
    emit?.({ type: 'pitch' });
}

export const levelOf = (state, side) => state.auto?.[side] ?? state.level;

function swing(state, x, y, emit) {
    const p = state.pitch;
    const jitter = [random(state) * 2 - 1, random(state) * 2 - 1];
    const hit = contact({ dt: p.t - p.T, ax: x, ay: y, bx: p.x, by: p.y, level: state.level, jitter });
    p.swung = { x, y, t: p.t, miss: hit.miss ?? null };
    if (!hit.miss) settle(state, { type: 'hit', ball: hit }, emit);
    else emit?.({ type: 'whiff' });
}

const point = (v) => Number.isInteger(v) && Math.abs(v) <= RANGE * 100;

export function applyCommand(state, command, emit) {
    if (state.phase !== 'play' || !command || state.auto) return false;
    const { type, x, y, kind } = command;
    if (!point(x) || !point(y)) return false;
    if (type === 'swing') {
        if (state.half !== 0 || state.sub !== 'pitch' || state.pitch.swung) return false;
        state.log.push([state.frame, x, y]);
        swing(state, x / 100, y / 100, emit);
        return true;
    }
    if (type !== 'pitch' || state.half !== 1 || state.sub !== 'choose' || !KINDS.includes(kind)) return false;
    state.log.push([state.frame, x, y, kind]);
    // 投げる球は、少しだけ狙いから散る
    launch(state, { kind, x: x / 100 + (random(state) - 0.5) * 0.24, y: y / 100 + (random(state) - 0.5) * 0.24 }, emit);
    return true;
}

export function step(state, emit) {
    if (state.phase !== 'play' || state.sub === 'choose') return;
    state.frame++;
    if (state.sub === 'change') {
        if (--state.wait <= 0) {
            state.sub = 'ready';
            state.wait = READY;
        }
        return;
    }
    if (state.sub === 'ready') {
        if (--state.wait > 0) return;
        if (state.half === 0 || state.auto) launch(state, cpuPitch(state, levelOf(state, 1 - state.half)), emit);
        else {
            state.sub = 'choose';
            emit?.({ type: 'choose' });
        }
        return;
    }
    if (state.sub === 'result') {
        if (--state.wait > 0) return;
        state.pitch = null;
        if (state.outs >= 3) changeSide(state, emit);
        else {
            state.sub = 'ready';
            state.wait = READY;
        }
        return;
    }
    const p = state.pitch;
    p.t++;
    if (p.plan && !p.swung && p.t === p.plan.t) swing(state, p.plan.x, p.plan.y, emit);
    if (state.sub === 'pitch' && p.t >= p.T + AFTER) {
        const type = p.swung ? 'whiff' : inZone(p.x, p.y) ? 'strike' : 'ball';
        settle(state, { type, miss: p.swung?.miss }, emit);
    }
}

export const outcomeOf = (state) => ({ score: state.score[0], won: state.score[0] > state.score[1], draw: state.score[0] === state.score[1] });

// 記録（[刻み, x, y] か [刻み, x, y, 球種]）を、同じ刻みで入れ直す
export function replay({ level, seed, innings }, log, frames) {
    const state = createGame({ level, seed, innings });
    let at = 0;
    for (;;) {
        while (at < log.length && log[at][0] === state.frame) {
            const [, x, y, kind] = log[at++];
            applyCommand(state, kind ? { type: 'pitch', kind, x, y } : { type: 'swing', x, y });
        }
        if (state.frame >= frames || state.phase !== 'play' || state.sub === 'choose') return state;
        step(state);
    }
}

export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level) || !INNINGS.includes(saved.innings)) return null;
    if (![saved.rng, saved.cpuRng, saved.frame, saved.wait, saved.inning, saved.half, saved.outs].every(Number.isFinite)) return null;
    if (!['ready', 'choose', 'pitch', 'result', 'change'].includes(saved.sub) || (saved.sub === 'pitch' && !saved.pitch)) return null;
    if (![saved.score, saved.bases, saved.log, saved.recent].every(Array.isArray)) return null;
    return JSON.parse(JSON.stringify(saved));
}
