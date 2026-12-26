/**
 * 連破（DOM は使わない）：1つの戦術のまま、勝ち抜きの相手に1人目から順に挑み、突破できなかった所で終わる
 * 1人につき決まった3戦、2勝で突破。こちらは席0。本番の勝ち抜き・ヒント・通信簿とは別のシードを使う
 * 星・しばり・指揮の印・最少の行数には数えない。残すのは、最高の人数とそのときの戦術だけ
 */

import { STAGES, judge, upperOpen } from './stages.js';
import { loadJson, saveJson } from './safe-storage.js';
import { normalizeTactic } from './rules.js';
import { runInWorker } from './worker-run.js';

export const STREAK_KEY = 'thirdforce.streak';

export const streakOpen = (progress) => upperOpen(progress);

// seedNo は並びを変えても変わらない番号（なければ今の順番）
export const streakStage = (stage) => ({ ...stage, seeds: [1, 2, 3].map((k) => 7200000 + (stage.seedNo ?? stage.no) * 10 + k) });

// index 番目の相手との3戦
export function fightAt(tactic, index) {
    const stage = streakStage(STAGES[index]);
    const { games, wins, cleared } = judge(stage, tactic);
    return { id: stage.id, games, wins, cleared };
}

// 突破できた人数（先頭から続いた分）
export function beatenOf(fights) {
    const stop = fights.findIndex((f) => !f.cleared);
    return stop < 0 ? fights.length : stop;
}

export const streakOver = (fights) => fights.length >= STAGES.length || fights.some((f) => !f.cleared);

// 最高の記録 { n, tactic }。なければ、または壊れていれば null
export function loadStreak() {
    const saved = loadJson(STREAK_KEY, null);
    if (!saved || !Number.isInteger(saved.n) || saved.n < 1 || saved.n > STAGES.length) return null;
    try {
        return { n: saved.n, tactic: normalizeTactic(saved.tactic) };
    } catch {
        return null;
    }
}

// 人数が増えたときだけ書き換える。返り値は書き換える前の最高の人数
export function recordStreak(n, tactic) {
    const before = loadStreak()?.n ?? 0;
    if (n > before) saveJson(STREAK_KEY, { v: 1, n, tactic: normalizeTactic(tactic) });
    return before;
}

const createWorker = () => new Worker(new URL('./streak-worker.js', import.meta.url), { type: 'module' });

// 1人ずつ計算して onFight に渡し、終わる所まで進める。Worker が使えなければ、画面の側で1人ずつ
export function runStreak(tactic, onFight, onError, create = createWorker) {
    const fights = [];
    let timer = null;
    let stopped = false;
    const take = (fight) => { fights.push(fight); onFight(fight); };
    const direct = () => {
        const next = () => {
            try {
                const fight = fightAt(tactic, fights.length);
                if (!streakOver([...fights, fight])) timer = setTimeout(next, 0);
                take(fight);
            } catch (error) {
                onError(error.message);
            }
        };
        timer = setTimeout(next, 0);
    };
    const stopWorker = runInWorker(create, { tactic }, {
        onData: (data, end) => {
            if (stopped) return;
            if (data.error) { end(); onError(data.error); return; }
            if (streakOver([...fights, data.fight])) end();
            take(data.fight);
        },
        onFail: () => { if (fights.length === 0) direct(); else onError('計算できませんでした'); }
    });
    return { stop: () => { stopped = true; stopWorker(); clearTimeout(timer); } };
}
