// packages/puzzle-kit 0.12.2 からコピーしたファイル。ここでは直さず、packages/puzzle-kit で直してから同期する
/**
 * 1人用の遊び（フリープレイ・今日のパズル・タイムアタック）のロジック。DOM に触れない
 *
 * 操作はすべて applyCommand に通し、受け付けた操作だけを commands に記録する。replay(setup, commands) で同じ局面に戻せる
 * 時間は操作に付けた t（遊び始めてからのミリ秒。止めていた間は数えない）で持ち、ロジックは時計を見ない
 *
 * 操作：
 *   { type: 'input', t, input }  今の問題に入力する（種類の applyInput に渡す）。解けたら次の問題へ進む
 *   { type: 'hint', t }          ヒントを見る（時間を計る遊びでは HINT_PENALTY_MS を足す）
 *   { type: 'undo', t }          今の問題の、1つ前の入力に戻す
 *   { type: 'redo', t }          待ったで戻した手を、1つやり直す
 *   { type: 'reset', t }         今の問題を、何も書いていない状態に戻す
 *   { type: 'mark', t }          今の盤面に目印を付ける（「ここから試す」）
 *   { type: 'unmark', t }        目印を消す
 *   { type: 'rewind', t }        目印の盤面まで戻して、目印を消す（戻したことも1手として、待ったで取り消せる）
 */

import { getType } from './puzzles/registry.js';
import { buildPuzzle } from './puzzle-set.js';

export const HINT_PENALTY_MS = 15000;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// タップのたびに 0→1→2→0 と切り替わる種類（marks・cells・bridges の値）。2回押して入れる手は、1回目の値を途中とみなす
export const TAP_CYCLE_TYPES = new Set(['bimaru', 'binary-grid', 'creek', 'hashi', 'heyawake', 'hitori', 'kakurasu', 'kurodoko', 'lightup', 'norinori', 'slant', 'star-battle', 'tapa', 'tents', 'yajilin', 'yin-yang']);

const startsWith = (long, short) => short.length <= long.length && short.every((v, i) => v === long[i]);

// 線1本（マスの番号の並び）の進み。どちらの端から引いてもよいので、目標の先頭部分（逆向きも）までは途中
function lineProgress(a, b, c) {
    if (same(a, b)) return 'done';
    const part = startsWith(b, c) || startsWith([...b].reverse(), c);
    if (part && c.length === b.length) return 'done';
    if (part || same(c, a)) return 'open';
    // 示した線が、ほかの線を切るとき：なぞっている途中は、切られる線が少しずつ短くなる
    return startsWith(a, b) && startsWith(a, c) && c.length >= b.length ? 'open' : 'broken';
}

// ヒントで示した手が、どこまで盤に入ったか。'done' 入りきった・'open' まだ残っている・'broken' 示した手と食い違う手が入った
//   before はヒントを出した盤面、target は before に示した手を当てた盤面、state は今の盤面
//   示した手が変える所だけを見る（ほかのマスに手を入れても 'open' のまま）。並びの長さが変わる所は、まとめて1つの値として比べる
//   sets は、状態の中で「置いた物の一覧」（順番や位置に意味がない並び。辺の番号・長方形）の名前（setKeys）。長さが同じでも、中身の有り無しで比べる
//   paths（線の並び）は、線ごとに先頭から引いた分を途中とみなす（lineProgress）
//   previous は今の手を入れる前の盤面で、TAP_CYCLE_TYPES の種類だけ渡す。今の手で切り替わったマスが、2回押しの1回目なら途中とみなす
export function hintProgress(before, target, state, sets = [], previous = undefined) {
    if (same(before, target)) return 'broken'; // 盤面を変えない手は、次の操作で消す
    // 一覧：示した手で増える物がすべてあり、減る物がすべてなければ入りきり。増える長方形に重なる別の長方形を置いたら食い違い
    const asSet = (a, b, c) => {
        const [from, to, now] = [a, b, c].map(list => new Set(list.map(item => JSON.stringify(item))));
        const added = b.filter(item => !from.has(JSON.stringify(item)));
        const removed = [...from].filter(item => !to.has(item));
        if (added.every(item => now.has(JSON.stringify(item))) && !removed.some(item => now.has(item))) return 'done';
        const others = c.filter(item => !from.has(JSON.stringify(item)) && !to.has(JSON.stringify(item)));
        const overlaps = (x, y) => Array.isArray(x) && x.length === 4 && x[0] <= y[2] && y[0] <= x[2] && x[1] <= y[3] && y[1] <= x[3];
        return added.some(item => others.some(other => overlaps(other, item))) ? 'broken' : 'open';
    };
    const walk = (a, b, c, p) => {
        if (same(a, b)) return 'done';
        const parts = [a, b, c];
        const lists = parts.every(Array.isArray) && a.length === b.length && a.length === c.length;
        const keys = !lists && parts.every(v => v !== null && typeof v === 'object' && !Array.isArray(v)) ? Object.keys(a) : null;
        if (lists || (keys && same(keys, Object.keys(b)) && same(keys, Object.keys(c)))) {
            let result = 'done';
            for (const key of keys ?? a.keys()) {
                let part;
                if (sets.includes(key)) part = asSet(a[key], b[key], c[key]);
                else if (key === 'paths' && [a, b, c].every(board => board[key].every(Array.isArray))) {
                    const lines = a[key].map((line, i) => lineProgress(line, b[key][i], c[key][i]));
                    part = lines.includes('broken') ? 'broken' : lines.includes('open') ? 'open' : 'done';
                } else part = walk(a[key], b[key], c[key], p?.[key]);
                if (part === 'broken') return 'broken';
                if (part === 'open') result = 'open';
            }
            return result;
        }
        if (same(c, b)) return 'done';
        if (same(c, a)) return 'open';
        const passing = p !== undefined && p !== c && [a, b, c].every(v => v === 0 || v === 1 || v === 2) && b === (a + 2) % 3 && c === (a + 1) % 3;
        return passing ? 'open' : 'broken';
    };
    return walk(before, target, state, previous);
}

// はじめの状態で空の並びになっている名前が、置いた物の一覧。moves は順番のある手の記録なので入れない
export const setKeys = (initial) => Object.keys(initial ?? {}).filter(key => key !== 'moves' && Array.isArray(initial[key]) && !initial[key].length);

// 盤面を変える前に呼ぶ：今の盤面を待ったで戻れるようにして、やり直しの分を捨てて、次の盤面にする
// box は { states, history, future, marks }（1人用の session と、オンラインの画面の play が同じ形で持つ）
export function pushState(box, index, next) {
    box.history[index].push(box.states[index]);
    box.future[index] = [];
    box.states[index] = next;
}

// 入力のほかの盤面の操作（undo・redo・reset・mark・unmark・rewind）。できたら null、できなければ理由
export function editBoard(box, index, type, initial) {
    const state = box.states[index];
    const mark = box.marks[index];
    switch (type) {
        case 'undo':
            if (!box.history[index].length) return '戻せる手がありません';
            box.future[index].push(state);
            box.states[index] = box.history[index].pop();
            return null;
        case 'redo':
            if (!box.future[index].length) return 'やり直せる手がありません';
            box.history[index].push(state);
            box.states[index] = box.future[index].pop();
            return null;
        case 'reset':
            if (same(initial, state)) return 'まだ何も書いていません';
            pushState(box, index, initial);
            return null;
        case 'mark':
            if (mark !== null && same(mark, state)) return 'ここには目印があります';
            box.marks[index] = state;
            return null;
        case 'unmark':
            if (mark === null) return '目印がありません';
            box.marks[index] = null;
            return null;
        case 'rewind':
            if (mark === null || same(mark, state)) return '戻す手がありません';
            pushState(box, index, mark);
            box.marks[index] = null;
            return null;
        default:
            return '知らない操作です';
    }
}

export const MODES = {
    free: { label: 'フリープレイ', timed: false },
    daily: { label: '今日のパズル', timed: true },
    attack: { label: 'タイムアタック', timed: true },
    stage: { label: 'ステージ', timed: false } // 種類に stages があるときだけ（stages.js）。setup に stageId を持つ
};

// setup: { mode, plan: [{ type, difficulty, seed }], cpuLevel?, dailyKey?, stageId? }
export function createSession(setup) {
    const puzzles = setup.plan.map(buildPuzzle);
    return {
        setup,
        puzzles,
        index: 0,
        states: puzzles.map(entry => getType(entry.type).initialState(entry.puzzle)),
        history: puzzles.map(() => []), // 待ったで戻る前の状態（問題ごと）
        future: puzzles.map(() => []),  // やり直しで進む状態
        marks: puzzles.map(() => null), // 「ここから試す」の盤面
        solvedAt: puzzles.map(() => null),
        hints: puzzles.map(() => 0),
        penaltyMs: 0,
        t: 0,
        phase: 'playing',
        commands: []
    };
}

export const currentType = (session) => getType(session.puzzles[session.index].type);
export const currentPuzzle = (session) => session.puzzles[session.index];
export const isTimed = (session) => Boolean(MODES[session.setup.mode]?.timed);

// 受け付けたら { ok: true, events, hint? }。断ったら { ok: false, error }（状態は変えない）
export function applyCommand(session, command) {
    if (session.phase !== 'playing') return { ok: false, error: 'もう終わっています' };
    const t = command?.t;
    if (!Number.isFinite(t) || t < session.t) return { ok: false, error: '時間がおかしい操作です' };
    const index = session.index;
    const entry = session.puzzles[index];
    const type = getType(entry.type);
    const state = session.states[index];
    const events = [];
    let hint = null;

    switch (command.type) {
        case 'input': {
            const next = type.applyInput(entry.puzzle, state, command.input);
            if (next === state) return { ok: false, error: '変わらない入力です' };
            pushState(session, index, next);
            events.push('input');
            break;
        }
        case 'hint': {
            hint = type.hint(entry.puzzle, state);
            if (!hint) return { ok: false, error: 'ヒントはありません' };
            session.hints[index]++;
            if (isTimed(session)) session.penaltyMs += HINT_PENALTY_MS;
            events.push('hint');
            break;
        }
        default: {
            const error = editBoard(session, index, command.type, command.type === 'reset' ? type.initialState(entry.puzzle) : null);
            if (error) return { ok: false, error };
            events.push(command.type);
        }
    }

    session.t = t;
    session.commands.push(command);
    if (command.type !== 'hint' && type.check(entry.puzzle, session.states[index]).solved) {
        session.solvedAt[index] = t;
        events.push('solved');
        if (index + 1 < session.puzzles.length) session.index = index + 1;
        else {
            session.phase = 'done';
            events.push('finished');
        }
    }
    return { ok: true, events, hint };
}

// 記録から同じ局面を作り直す
export function replay(setup, commands) {
    const session = createSession(setup);
    for (const command of commands) {
        const result = applyCommand(session, command);
        if (!result.ok) throw new Error(`記録を再現できません: ${result.error}`);
    }
    return session;
}

// 合計の時間（ヒントの加算を含む）。終わっていなければ now（今の t）までで数える
export function totalTime(session, now = session.t) {
    const end = session.phase === 'done' ? session.solvedAt[session.solvedAt.length - 1] : now;
    return end + session.penaltyMs;
}

// 問題ごとにかかった時間（解いていなければ null）
export function puzzleTimes(session) {
    return session.solvedAt.map((at, i) => (at === null ? null : at - (i ? session.solvedAt[i - 1] : 0)));
}

export const solvedCount = (session) => session.solvedAt.filter(at => at !== null).length;
