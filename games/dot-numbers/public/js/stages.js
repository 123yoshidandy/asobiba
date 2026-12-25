// packages/puzzle-kit 0.12.4 からコピーしたファイル。ここでは直さず、packages/puzzle-kit で直してから同期する
/**
 * ステージ（面1・面2…を順に進む・選ぶ）。DOM に触れない
 * 種類の stages（registry.js の先頭のコメント）がなければ、ステージの遊びはない
 *
 * stages: [{ difficulty, seed, label? }]  並べた順が、進む順。1面は、その難しさとシードで作る問題（generate(seed, difficulty)）
 *   ステージの id は `<難しさ>:<シード>`。クリア済みの保存（<頭>.stages）は { cleared: { <id>: 1 } }。ステージの並びを変えても、id が同じなら記録は残る
 *   label は、その難しさの中で何番目か（1, 2, …）を、なければ使う
 */

// 難しさ（どの種類も同じ3段階。registry.js と同じ。registry.js はゲームの game.js を読むので、ここでは読まない）
const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];

export const stageIdOf = (difficulty, seed) => `${difficulty}:${seed}`;

// 種類の stages の決まり（満たさなければ理由の文を返す。よければ null）
export function stagesProblem(stages) {
    if (stages === undefined || stages === null) return null;
    if (!Array.isArray(stages) || stages.length === 0) return 'stages は1つ以上の配列';
    const ids = new Set();
    for (const stage of stages) {
        if (!stage || !DIFFICULTY_IDS.includes(stage.difficulty) || !Number.isInteger(stage.seed) || stage.seed < 0) return 'stages の要素は { difficulty（easy・normal・hard）, seed（0 以上の整数） }';
        if (stage.label !== undefined && typeof stage.label !== 'string') return 'stages の label は文字列';
        ids.add(stageIdOf(stage.difficulty, stage.seed));
    }
    return ids.size === stages.length ? null : 'stages の（難しさ, シード）が重なっている';
}

// 画面で使う形：[{ id, difficulty, seed, label, number（その難しさの中の番号。1 から） }]。ステージがない種類は null
export function stageList(type) {
    if (!type?.stages || stagesProblem(type.stages)) return null;
    const counts = {};
    return type.stages.map(stage => {
        const number = (counts[stage.difficulty] = (counts[stage.difficulty] ?? 0) + 1);
        return { id: stageIdOf(stage.difficulty, stage.seed), difficulty: stage.difficulty, seed: stage.seed, label: stage.label ?? String(number), number };
    });
}

export const inGroup = (list, difficulty) => list.filter(stage => stage.difficulty === difficulty);
export const stageById = (list, id) => list.find(stage => stage.id === id) ?? null;

// 1面を遊ぶための組（session の setup.plan と同じ形）
export const stagePlan = (type, stage) => [{ type: type.id, difficulty: stage.difficulty, seed: stage.seed }];

// 保存から読んだ値を { cleared: { id: 1 } } の cleared にそろえる（壊れた値でも投げない）
export function normalizeCleared(raw) {
    const cleared = {};
    const source = raw && typeof raw === 'object' ? raw.cleared : null;
    if (source && typeof source === 'object') for (const [id, value] of Object.entries(source)) if (value) cleared[id] = 1;
    return cleared;
}

// クリアした面を足す。初めてなら true
export function markCleared(cleared, id) {
    if (cleared[id]) return false;
    cleared[id] = 1;
    return true;
}

// その難しさで、まだクリアしていない最初の面（全部クリア済みなら最初の面）。難しさに面がなければ null
export function firstOpen(list, cleared, difficulty) {
    const group = inGroup(list, difficulty);
    return group.find(stage => !cleared[stage.id]) ?? group[0] ?? null;
}

// 同じ難しさの中で、次の面（最後の面なら null）
export function nextStage(list, id) {
    const stage = stageById(list, id);
    if (!stage) return null;
    const group = inGroup(list, stage.difficulty);
    return group[group.findIndex(s => s.id === id) + 1] ?? null;
}

// 面のボタンを押したとき、始めるか、確かめるか。解きかけがあるときは、同じ面を2回押すと始める（armed は1回目の { id, at }）
// armed を返したら始めない。指やマウスの二度押しは、guardMs の間は数えない（キーボードは待たせない）
export function pressStage(armed, id, { hasSave, now, pointer = false, guardMs = 0 }) {
    if (!hasSave) return { armed: null };
    if (armed?.id !== id) return { armed: { id, at: now } };
    return { armed: pointer && now < armed.at + guardMs ? armed : null };
}
