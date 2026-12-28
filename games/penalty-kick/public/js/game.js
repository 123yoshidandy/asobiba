/**
 * PK戦のルール（DOM に触れない）。乱数は state.rng に持つ
 * コースは 0〜5（0〜2 が上、3〜5 が下。左・真ん中・右の順）
 * 操作（applyCommand）：{ type: 'pick', zone }。あなたが蹴る番なら蹴るコース、守る番なら飛ぶコース
 */

import { nextRandom } from './random.js';
import { ZONES, MISS, saveChance, choose, normalizeLevel, CPU_LEVELS } from './cpu-player.js';
import { CPU_LEVEL_LABELS } from './cpu-levels.js';

export const FPS = 60;
export const LEVELS = CPU_LEVELS;
export const LEVEL_LABELS = CPU_LEVEL_LABELS;
export const ROUNDS = 5;
export const MAX_ROUNDS = 20;       // ここまで同点なら引き分け
export const ZONE_NAMES = ['左上', '中央上', '右上', '左下', '中央下', '右下'];
export { normalizeLevel };

export function createGame({ level = 'normal', seed = 1 } = {}) {
    return { version: 1, level: normalizeLevel(level), seed: seed >>> 0, rng: seed >>> 0, phase: 'play', kicks: [], log: [] };
}

// 次に蹴る側
export const kickerOf = (state) => (state.kicks.length % 2 === 0 ? 'you' : 'cpu');
export const goalsOf = (state, by) => state.kicks.filter(k => k.by === by && k.result === 'goal').length;

// 勝ちが決まったら 'you' / 'cpu' / 'draw'、まだなら null
export function judge(state) {
    const you = goalsOf(state, 'you');
    const cpu = goalsOf(state, 'cpu');
    const yours = state.kicks.filter(k => k.by === 'you').length;
    const theirs = state.kicks.length - yours;
    if (yours <= ROUNDS && theirs <= ROUNDS) {
        if (you > cpu + (ROUNDS - theirs)) return 'you';
        if (cpu > you + (ROUNDS - yours)) return 'cpu';
    }
    if (yours !== theirs || yours < ROUNDS) return null;
    if (you !== cpu) return you > cpu ? 'you' : 'cpu';
    return yours >= MAX_ROUNDS ? 'draw' : null;
}

export function applyCommand(state, command) {
    const zone = command?.zone;
    if (command?.type !== 'pick' || state.phase !== 'play') return false;
    if (!Number.isInteger(zone) || zone < 0 || zone >= ZONES) return false;
    const random = () => {
        const r = nextRandom(state.rng);
        state.rng = r.state;
        return r.value;
    };
    const by = kickerOf(state);
    // CPU は、今のあなたの選択を知らずに決める
    const other = choose(state.kicks, by === 'you' ? 'keep' : 'kick', state.level, random);
    const kick = by === 'you' ? zone : other;
    const dive = by === 'you' ? other : zone;
    const result = random() < MISS[kick] ? 'miss' : random() < saveChance(kick, dive) ? 'save' : 'goal';
    state.kicks.push({ by, kick, dive, result });
    state.log.push(zone);
    if (judge(state)) state.phase = 'over';
    return true;
}

export const outcomeOf = (state) => ({
    score: Math.max(0, goalsOf(state, 'you') - goalsOf(state, 'cpu')), won: judge(state) === 'you',
    draw: judge(state) === 'draw'
});

export function replay({ level, seed }, log) {
    const state = createGame({ level, seed });
    for (const zone of log) applyCommand(state, { type: 'pick', zone });
    return state;
}

// 保存は、選んだコースの記録から作り直す。壊れた保存と、終わった回は読まない
export function restore(saved) {
    if (saved?.version !== 1 || !LEVELS.includes(saved.level) || !Number.isFinite(saved.seed) || !Array.isArray(saved.log)) return null;
    const state = replay(saved, saved.log);
    return state.phase === 'play' && state.log.length === saved.log.length ? state : null;
}
