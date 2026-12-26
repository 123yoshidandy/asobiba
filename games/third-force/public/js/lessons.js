/**
 * 戦術の手ほどき：1課で1つずつ覚える。始めの戦術のままでは勝てず、案内どおりに直せば勝てる（シードは決まっている）
 * 合格は「勝つこと」だけ。案内と違う直し方でもよい
 */

import { defaultArms, normalizeTactic } from './rules.js';
import { runBattle } from './battle.js';
import { loadJson, saveJson } from './safe-storage.js';

const line = (when, act, wait = 0) => ({ on: true, when, act, wait });
const save = { k: 'save' };
const spawn = (unit, at) => ({ k: 'spawn', unit, at });
const always = { k: 'always' };
const form = (i) => ({ k: 'formation', i });
const money = (n) => ({ k: 'money', op: 'lt', n });
const threat = (cls, dist, unless = []) => ({ k: 'threat', cls, dist, unless });
const infantry = (ys) => ys.map((y) => ({ type: 'infantry', y }));
const tactic = (name, rules, { formations = [], arms = {} } = {}) => {
    const base = defaultArms();
    for (const [type, change] of Object.entries(arms)) base[type] = { ...base[type], ...change };
    return normalizeTactic({ name, rules, formations, arms: base });
};

const STILL = { tank: { advance: 'home' } };

export const LESSONS = [
    {
        id: 'spawn', title: '兵器を出す',
        task: '戦いは自動。前もって書いたルールのとおりに兵器が出ます。歩兵が敵陣に着けば勝てます。',
        guide: '1行目を押し、行動を「ためる」から「出撃」に変える',
        why: '「いつでも → 出撃」の行が、お金のあるかぎり歩兵を送り続けました。',
        start: tactic('手ほどき', [line([always], save)]),
        foe: tactic('まと', [line([always], save)]),
        solution: tactic('手ほどき', [line([always], spawn('infantry', 'random'))])
    },
    {
        id: 'target', title: '効く兵種を、対象の高さに',
        task: '敵の爆撃機は歩兵では撃てません。空を撃てる兵器を、敵が来る高さに出して止めよう。',
        guide: '「行を足す」→ 条件は「脅威」（空・50以内のまま）、行動は対空ミサイルを「対象の高さ」に',
        why: '「脅威」で見つけた敵の高さに対空ミサイルを出し、爆撃機を撃ち落としました。',
        start: tactic('手ほどき', [line([always], spawn('infantry', 'random'), 1)]),
        foe: tactic('爆撃隊', [line([always], spawn('bomber', 'random'))]),
        solution: tactic('手ほどき', [line([threat('air', 50)], spawn('missile', 'target')), line([always], spawn('infantry', 'random'), 1)])
    },
    {
        id: 'save', title: 'お金をためる',
        task: '安い歩兵の行がお金を使い切り、下の爆撃機（2000）が出せません。先にためる行を作ろう。',
        guide: '「行を足す」→ 条件は「お金」（2000未満のまま）、行動は「ためる」。「↑ 上へ」で1行目にする',
        why: '2000 たまるまで下の行を止めたので、戦車では撃てない爆撃機が出せました。',
        start: tactic('手ほどき', [line([{ k: 'chance', n: 50 }], spawn('infantry', 'random')), line([always], spawn('bomber', 'weakest'))]),
        foe: tactic('戦車番', [line([threat('ground', 100, ['tank'])], spawn('tank', 'target')), line([always], save)], { arms: STILL }),
        solution: tactic('手ほどき', [line([money(2000)], save), line([{ k: 'chance', n: 50 }], spawn('infantry', 'random')), line([always], spawn('bomber', 'weakest'))])
    },
    {
        id: 'formation', title: '編成で攻める',
        task: '1体ずつ出すと、1体ずつ倒されます。「編成」は何体もまとめて出します。',
        guide: '1行目の行動を「編成」に変える（編成Aには歩兵6体を入れてあります）',
        why: '6体をまとめて出したので、相手の迎え撃ちが間に合いませんでした。',
        start: tactic('手ほどき', [line([always], spawn('infantry', 'middle'))], { formations: [infantry([0, 20, 40, 60, 80, 100])] }),
        foe: tactic('戦車番', [line([threat('ground', 100)], spawn('tank', 'target')), line([always], save)]),
        solution: tactic('手ほどき', [line([always], form(0))], { formations: [infantry([0, 20, 40, 60, 80, 100])] })
    },
    {
        id: 'arms', title: '兵器の動き',
        task: '歩兵が自陣の前で止まっていて、敵陣に着きません。出したあとの動きを直そう。',
        guide: '上の「兵器の動き」を開き、歩兵の「進む先」を「敵陣まで」にする',
        why: '出したあとの動きも戦術のうち。歩兵が敵陣まで進んで、陣地を削りました。',
        start: tactic('手ほどき', [line([always], spawn('infantry', 'random'))], { arms: { infantry: { advance: 'home' } } }),
        foe: tactic('歩兵隊', [line([money(5000)], save), line([always], spawn('infantry', 'random'))]),
        solution: tactic('手ほどき', [line([always], spawn('infantry', 'random'))])
    },
    {
        id: 'time', title: '時間で切り替える',
        task: '敵の戦車は20秒で打ち止めです。守ったあと、30秒から攻めに切り替えよう。',
        guide: '「行を足す」→ 条件は「時間」（30秒から）、行動は「編成」',
        why: '前半は守り、時間が来たら歩兵の編成で攻めました。守るだけでは引き分けです。',
        start: tactic('手ほどき', [line([threat('ground', 100, ['tank'])], spawn('tank', 'target')), line([always], save)], { formations: [infantry([10, 30, 50, 70, 90])] }),
        foe: tactic('前半型', [line([{ k: 'time', op: 'lt', n: 20 }, { k: 'money', op: 'ge', n: 2000 }], spawn('tank', 'random')), line([always], save)]),
        solution: tactic('手ほどき', [line([threat('ground', 100, ['tank'])], spawn('tank', 'target')), line([{ k: 'time', op: 'ge', n: 30 }], form(0)), line([always], save)], { formations: [infantry([10, 30, 50, 70, 90])] })
    }
];

// まだ終えていない最初の課（全部終えていれば null）
export const nextLesson = (done) => LESSONS.find((l) => !done.includes(l.id)) ?? null;

// タイトルの手ほどきの入口の文。全部終えたら出さない（null）
export function lessonEntry(done) {
    const count = LESSONS.filter((l) => done.includes(l.id)).length;
    if (count === 0) return 'はじめての方は「戦術の手ほどき」';
    return count < LESSONS.length ? `手ほどきの続き（${count}/${LESSONS.length}）` : null;
}

export const LESSON_SEED = 1;
export const lessonById = (id) => LESSONS.find((l) => l.id === id) ?? null;
export const passes = (lesson, mine) => runBattle({ seed: LESSON_SEED, tactics: [mine, lesson.foe] }).winner === 0;

export const LESSONS_KEY = 'thirdforce.lessons';

// 終えた課の id。壊れた値は、ないものとして読む
export function loadDone() {
    const saved = loadJson(LESSONS_KEY, null);
    const list = Array.isArray(saved?.done) ? saved.done : [];
    return LESSONS.map((l) => l.id).filter((id) => list.includes(id));
}

export function markDone(id) {
    const done = loadDone();
    if (!lessonById(id) || done.includes(id)) return;
    saveJson(LESSONS_KEY, { v: 1, done: [...done, id] });
}
