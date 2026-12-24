// packages/puzzle-kit 0.10.0 からコピーしたファイル。ここでは直さず、packages/puzzle-kit で直してから同期する
/**
 * オンラインの早解きのロジック（サーバーのゲームの定義と、画面の表示で使う。DOM に触れない）
 *
 * サーバーがシードを決めて同じ問題の組を作り、問題そのもの（手がかり）だけを配る。シードは保存もしない
 * 各人は端末で解き、解けた盤面を送る（submit）。サーバーは種類の check で確かめ、サーバーの時刻で解いた時間を記録する
 *   まちがった盤面を送ると WRONG_PENALTY_MS、ヒントを見ると HINT_PENALTY_MS を足す
 * CPU は始めるときに、問題ごとに解き終わる時刻を決める（cpu-player.js）。画面はその時刻とサーバーの時刻から進み具合を出す
 * 解いた盤面は覚えておき、自分が解き終えた人（と、終わったあとの全員）にだけ、ほかの人の分を見せる（raceView の boards）
 * まだ解いている人の途中の盤面も、端末から送られて（progress）覚えておき、同じ人にだけ見せる（raceView の live。進みのリアルタイム観戦）
 * 人（退出していない人）が全員解き終わるか、制限時間を過ぎたら終わる。順位は合計の時間（解いた時刻 + 加算）
 *
 * game：{ settings, puzzles: [{ type, difficulty, puzzle }], startAt, endsAt, phase, players, commands }
 *   players[i]：{ name, isCPU, left, solvedAt: [始めてからのミリ秒 | null], penaltyMs, hints, wrong, boards: [解けた盤面 | null], live: { index, state } | null（解いている途中の盤面） }
 *   commands：受け付けた操作の記録 [{ seat, command, at }]
 */

import { getType } from './puzzles/registry.js';
import { planSet, buildPuzzle, VARIANTS, normalizeVariant } from './puzzle-set.js';
import { cpuDurations, cumulative, normalizeLevel } from './cpu-player.js';
import { HINT_PENALTY_MS } from './session.js';

export { LEVEL_OPTIONS, normalizeLevel } from './cpu-player.js';
export const COUNTDOWN_MS = 3500;
export const TIME_LIMIT_MS = 30 * 60 * 1000;
export const WRONG_PENALTY_MS = 30000;
export const RACE_COUNTS = [3, 5];

// 盤の種類（variant）は、種類に variants があるゲームだけが持つ
export const defaultRaceSettings = () => ({ difficulty: 'normal', count: 3, cpuLevel: 'normal', ...(VARIANTS ? { variant: normalizeVariant(null) } : {}) });

export function createRace({ players, settings, random, now }) {
    const plan = planSet({ seed: Math.floor(random() * 2 ** 31), difficulty: settings.difficulty, count: settings.count, variant: settings.variant });
    const puzzles = plan.map(buildPuzzle);
    const startAt = now + COUNTDOWN_MS;
    const game = {
        settings: { ...settings },
        puzzles,
        startAt,
        endsAt: startAt + TIME_LIMIT_MS,
        phase: 'playing',
        players: players.map(player => ({
            name: player.name,
            isCPU: Boolean(player.isCPU),
            left: false,
            solvedAt: puzzles.map(() => null),
            boards: puzzles.map(() => null),
            penaltyMs: 0,
            hints: 0,
            wrong: 0,
            live: null
        })),
        commands: []
    };
    game.players.forEach((player, seat) => { if (player.isCPU) scheduleCpu(game, seat, random, 0); });
    return game;
}

// CPU の解き終わる時刻を、まだ解いていない問題の分だけ決める（from：始めてからのミリ秒。ここから解き始める）
export function scheduleCpu(game, seat, random, from) {
    const player = game.players[seat];
    const first = player.solvedAt.findIndex(at => at === null);
    if (first < 0) return;
    const rest = game.puzzles.slice(first);
    const times = cumulative(cpuDurations(rest, normalizeLevel(game.settings.cpuLevel), random), from);
    times.forEach((at, i) => { player.solvedAt[first + i] = at; });
}

// ---------- 端末から届く盤面の検査 ----------
// 種類ごとの状態の形は決まっていない（JSON にできる値）ので、何も書いていない状態（initialState）と見比べて、
// 型・キー・（空でない）配列の長さが合い、葉が「有限の数・真偽値・null・短い安全な文字列」だけのものを、この問題の状態として受ける。
// 観戦する端末は、受け取った状態を描くので、HTML に使える文字（< > & " '）を含む値や、形の違う値は配らない
const SAFE_TEXT = /^[\w.,:;#+\- ]{0,64}$/;
// 盤面そのものが文字列の種類（倉庫番の手順など）は、長くなるので別の上限にする。サーバーが受け取る1通の上限（8192字）に収まる長さ
const SAFE_STATE_TEXT = /^[\w.,:;#+\- ]{0,2000}$/;
const SAFE_KEY = /^[\w-]{1,32}$/;
const MAX_DEPTH = 8;
const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function anySafe(value, depth) {
    if (depth > MAX_DEPTH) return false;
    if (value === null || typeof value === 'boolean') return true;
    if (typeof value === 'number') return Number.isFinite(value);
    if (typeof value === 'string') return SAFE_TEXT.test(value);
    if (Array.isArray(value)) return value.every(item => anySafe(item, depth + 1));
    if (isPlain(value)) return Object.keys(value).every(key => SAFE_KEY.test(key) && anySafe(value[key], depth + 1));
    return false;
}

export function stateFits(initial, state, depth = 0) {
    if (depth > MAX_DEPTH) return false;
    if (initial === null || initial === undefined) return anySafe(state, depth);
    if (typeof initial === 'number') return typeof state === 'number' && Number.isFinite(state);
    if (typeof initial === 'boolean') return typeof state === 'boolean';
    if (typeof initial === 'string') return typeof state === 'string' && SAFE_STATE_TEXT.test(state);
    if (Array.isArray(initial)) {
        if (!Array.isArray(state)) return false;
        if (initial.length > 0 && state.length !== initial.length) return false;
        return state.every((item, i) => stateFits(initial[i], item, depth + 1));
    }
    if (isPlain(initial)) {
        if (!isPlain(state)) return false;
        const keys = Object.keys(initial);
        if (keys.length > 0 && (Object.keys(state).length !== keys.length || keys.some(key => !(key in state)))) return false;
        return Object.keys(state).every(key => SAFE_KEY.test(key) && stateFits(initial[key], state[key], depth + 1));
    }
    return false;
}

const initialStates = new WeakMap();
function fitsPuzzle(entry, state) {
    try {
        if (!initialStates.has(entry)) initialStates.set(entry, getType(entry.type).initialState(entry.puzzle));
        return stateFits(initialStates.get(entry), state);
    } catch {
        return false;
    }
}

export const nextIndex = (player) => player.solvedAt.findIndex(at => at === null);
// 再開したとき、手元で続けて解けているところの次の番号（first はサーバーがまだ認めていない最初の問題）
export function resumeIndex(states, first, isSolved) {
    let index = first;
    while (index < states.length && isSolved(index)) index++;
    return index;
}
export const isFinished = (player) => nextIndex(player) < 0;
export const totalOf = (player) => (isFinished(player) ? player.solvedAt[player.solvedAt.length - 1] + player.penaltyMs : null);
const elapsed = (game, now) => Math.max(0, now - game.startAt);

// 端末からの操作。受け付けたら { ok: true }、断るなら { ok: false, error }（断るときは game を変えない）
export function applyRaceCommand(game, seat, command, now) {
    const player = game.players[seat];
    if (game.phase !== 'playing') return { ok: false, error: 'もう終わっています' };
    if (!player || player.isCPU || player.left) return { ok: false, error: 'この席では操作できません' };
    const index = nextIndex(player);
    if (index < 0) return { ok: false, error: 'もう全部解いています' };
    if (!command || command.index !== index) return { ok: false, error: '今の問題ではありません' };
    const entry = game.puzzles[index];

    if (command.type === 'submit') {
        let solved = false;
        try {
            solved = fitsPuzzle(entry, command.state) && getType(entry.type).check(entry.puzzle, command.state).solved === true;
        } catch {
            solved = false;
        }
        const at = elapsed(game, now);
        if (solved) {
            player.solvedAt[index] = Math.max(at, index ? player.solvedAt[index - 1] : 0);
            (player.boards ??= game.puzzles.map(() => null))[index] = command.state;
            player.live = null;
        }
        else {
            player.wrong++;
            player.penaltyMs += WRONG_PENALTY_MS;
        }
        game.commands.push({ seat, command: { type: 'submit', index }, at }); // 盤面は boards にある（記録には残さない）
    } else if (command.type === 'progress') {
        // 解いている途中の盤面。観戦のためだけに覚える（操作の記録には残さず、時間や順位にも関わらない）
        if (!fitsPuzzle(entry, command.state)) return { ok: false, error: '盤面が正しくありません' };
        player.live = { index, state: command.state };
        return { ok: true };
    } else if (command.type === 'hint') {
        player.hints++;
        player.penaltyMs += HINT_PENALTY_MS;
        game.commands.push({ seat, command: { type: 'hint', index }, at: elapsed(game, now) });
    } else {
        return { ok: false, error: '知らない操作です' };
    }
    finishIfDone(game);
    return { ok: true };
}

// 人（退出していない人）が全員解き終わったら終える
export function finishIfDone(game) {
    if (game.phase !== 'playing') return false;
    const humans = game.players.filter(p => !p.isCPU && !p.left);
    if (humans.some(p => !isFinished(p))) return false;
    game.phase = 'end';
    return true;
}

// 制限時間で終える。CPU の解き終わる時刻は始めに全問ぶん決まっているので、制限時間より後の分は解いていないことにする
export function endByTimeLimit(game) {
    const limit = game.endsAt - game.startAt;
    game.players.forEach(player => { player.solvedAt = player.solvedAt.map(at => (at !== null && at > limit ? null : at)); });
    game.phase = 'end';
}

// 順位：解き終えた人は合計の時間の短い順、解き終えていない人は、解いた数の多い順・最後に解いた時刻の早い順
export function standings(game) {
    return game.players
        .map((player, seat) => ({ seat, player, solved: player.solvedAt.filter(at => at !== null).length, total: totalOf(player) }))
        .sort((a, b) => {
            if (a.total !== null && b.total !== null) return a.total - b.total || a.seat - b.seat;
            if (a.total !== null) return -1;
            if (b.total !== null) return 1;
            const lastA = Math.max(0, ...a.player.solvedAt.filter(at => at !== null));
            const lastB = Math.max(0, ...b.player.solvedAt.filter(at => at !== null));
            return b.solved - a.solved || lastA - lastB || a.seat - b.seat;
        })
        .map((row, i) => ({ ...row, rank: i + 1 }));
}

// ほかの人の解けた盤面（席ごと・問題ごと。自分の席と、解いていない問題、CPU の分は null）。まだ解いている間は見せない（答えが見えてしまうため）
function visibleBoards(game, seat) {
    const me = game.players[seat];
    if (game.phase !== 'end' && !(me && isFinished(me))) return null;
    return game.players.map((player, s) => (s === seat ? null : game.puzzles.map((_, i) => (player.solvedAt[i] !== null ? player.boards?.[i] ?? null : null))));
}

// ほかの人の、解いている途中の盤面（席ごと。自分の席・解き終えた人・CPU・まだ送られていない人は null）。boards と同じ人にだけ見せる
function visibleLive(game, seat) {
    const me = game.players[seat];
    if (game.phase !== 'end' && !(me && isFinished(me))) return null;
    return game.players.map((player, s) => (s === seat || player.isCPU || isFinished(player) ? null : player.live ?? null));
}

// 各席に送るビュー（問題と、全員の進み具合。シードと答えは入れない。boards は解き終えた人（と、終わったあと）だけ）
export function raceView(game, seat) {
    return {
        seat,
        phase: game.phase,
        settings: game.settings,
        startAt: game.startAt,
        endsAt: game.endsAt,
        puzzles: game.puzzles,
        players: game.players.map(player => ({
            name: player.name,
            isCPU: player.isCPU,
            left: player.left,
            solvedAt: player.solvedAt,
            penaltyMs: player.penaltyMs,
            hints: player.hints,
            wrong: player.wrong
        })),
        boards: visibleBoards(game, seat),
        live: visibleLive(game, seat),
        ranking: game.phase === 'end' ? standings(game).map(({ seat: s, rank, total, solved }) => ({ seat: s, rank, total, solved })) : null
    };
}

// その時刻（始めてからのミリ秒）までに解いた数（CPU は決めた時刻から、人は届いた結果から）
export const solvedBy = (player, at) => player.solvedAt.filter(t => t !== null && t <= at).length;
