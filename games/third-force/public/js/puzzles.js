/**
 * 詰め戦術（DOM は使わない）：配られた行のカードを選んで順に並べ、決まったシードの対戦を全部勝てば正解
 * 行の中身・兵器の動き・編成は変えられない。勝ち抜きの星や成績には数えない
 * 正解の数は scripts/puzzle-count.mjs で、全部の並びを試して数える。相手やカードを直したら数え直す
 */

import { defaultArms, normalizeTactic } from './rules.js';
import { runBattle } from './battle.js';
import { STAGES } from './stages.js';
import { loadJson, saveJson } from './safe-storage.js';

const line = (when, act, wait = 0) => ({ on: true, when: Array.isArray(when) ? when : [when], act, wait });
const save = { k: 'save' };
const spawn = (unit, at) => ({ k: 'spawn', unit, at });
const form = (i) => ({ k: 'formation', i });
const always = { k: 'always' };
const money = (n, op = 'lt') => ({ k: 'money', op, n });
const threat = (cls, dist, unless = []) => ({ k: 'threat', cls, dist, unless });
const near = (cls, has) => ({ k: 'near', cls, has });
const count = (who, cls, op, n) => ({ k: 'count', who, cls, op, n });
const time = (op, n) => ({ k: 'time', op, n });
const life = (who, op, n) => ({ k: 'life', who, op, n });

const row = (type, ys) => ys.map((y) => ({ type, y }));
const mix = (pairs) => pairs.map(([type, y]) => ({ type, y }));
const SIX = row('infantry', [0, 20, 40, 60, 80, 100]);
const BOMBERS = row('bomber', [10, 35, 65, 90]);
const STRIKE = mix([['cannon', 0], ['tank', 17], ['bomber', 33], ['bomber', 50], ['bomber', 67], ['bomber', 83], ['tank', 100]]);
const PUSH = mix([['tank', 0], ['infantry', 17], ['tank', 33], ['infantry', 50], ['infantry', 67], ['infantry', 83], ['infantry', 100]]);

const arms = (changes = {}) => {
    const base = defaultArms();
    for (const [type, change] of Object.entries(changes)) base[type] = { ...base[type], ...change };
    return base;
};

// 相手。勝ち抜きの相手は中身をそのまま使う
const stageFoe = (id) => {
    const stage = STAGES.find((s) => s.id === id);
    return normalizeTactic({ ...stage.tactic, name: stage.title });
};
const COLUMN = normalizeTactic({ name: '歩兵の列', rules: [line(money(3000), save), line(always, spawn('infantry', 'random'), 0.5)] });
const ARMORED = normalizeTactic({ name: '戦車隊', rules: [line(money(3000), save), line(always, spawn('tank', 'weakest'))] });
const HEAVY = arms({ tank: { keepFrom: 'attacker', keepDist: 60 }, bomber: { keepFrom: 'ground', keepDist: 60 } });
const PINCER = arms({ tank: { keepFrom: 'attacker', keepDist: 60 }, attacker: { keepFrom: 'antiAir', keepDist: 60, retreat: { empty: true, noTarget: true, lowLife: 0 } } });

/**
 * slots：置ける行の数。solution・miss は cards の番号を並べたもの（solution は正解の例、miss はありがちな外れ）
 * why：解いたあとの一言
 */
export const PUZZLES = [
    {
        id: 'guard', title: '攻めと守り', intro: '歩兵が次々に来る。爆撃機で陣地を削りたい。',
        foe: COLUMN, seeds: [1, 2, 3], slots: 2,
        cards: [
            line(money(2000), save),
            line(always, spawn('bomber', 'weakest')),
            line(always, spawn('attacker', 'weakest')),
            line(threat('air', 25), spawn('missile', 'target')),
            line(threat('ground', 75), spawn('tank', 'target')),
            line(money(1000), save)
        ],
        solution: [4, 1], miss: [1, 4], why: '戦車の迎え撃ちを上に置くと、敵が寄ったときは戦車を先に買い、余りが爆撃機に回ります。'
    },
    {
        id: 'timing', title: 'まとめて出す頃合い', intro: '敵は空と地上の大編隊。こちらも編成をまとめてぶつける。',
        foe: stageFoe('air'), seeds: [6001, 6002, 6003], slots: 2, formations: [STRIKE],
        cards: [
            line(money(7000, 'ge'), spawn('bomber', 'weakest')),
            line(always, spawn('cannon', 'random')),
            line(money(4000, 'ge'), form(0)),
            line(threat('air', 50), spawn('missile', 'target')),
            line(money(7000), save),
            line(threat('air', 50), spawn('cannon', 'random'))
        ],
        solution: [5, 2], miss: [5, 0], why: '空の迎え撃ちで身を守りながら、4000たまるたびに編成で押し返せました。'
    },
    {
        id: 'sky', title: '空を止めてから', intro: '攻撃機と爆撃機が飛んでくる。地上はがら空きだ。',
        foe: stageFoe('sky'), seeds: [4001, 4002, 4003], slots: 2,
        cards: [
            line(money(4000), save),
            line(always, spawn('infantry', 'weakest')),
            line(threat('air', 150), spawn('missile', 'middle')),
            line(money(4000, 'ge'), spawn('attacker', 'weakest')),
            line(threat('air', 75, ['missile']), spawn('missile', 'target')),
            line(threat('air', 75, ['fighter']), spawn('fighter', 'weakest'))
        ],
        solution: [4, 1], miss: [1, 4], why: '空を撃つ行を上に置かないと、歩兵がお金を使い切って対空ミサイルが出ません。'
    },
    {
        id: 'save', title: '使いすぎない', intro: '敵は戦車だけ。硬いので、正面から撃ち合うと苦しい。',
        foe: ARMORED, seeds: [1, 2, 3], slots: 3,
        cards: [
            line(always, spawn('infantry', 'weakest')),
            line(money(2000), save),
            line(always, spawn('attacker', 'weakest')),
            line(threat('ground', 75), spawn('tank', 'target')),
            line(money(4000), save),
            line(always, spawn('tank', 'weakest'), 3)
        ],
        solution: [3, 4, 0], miss: [4, 3, 0], why: '迎え撃ち、ためる、歩兵の順なら、ためている間も戦車を出せて、歩兵が戦車の代金を使いません。'
    },
    {
        id: 'clock', title: '30秒の号令', intro: '敵は歩兵で誘ってから、爆撃機の群れを出してくる。',
        foe: stageFoe('decoy'), seeds: [5001, 5002, 5003], slots: 3, formations: [SIX, BOMBERS],
        cards: [
            line(time('lt', 30), save),
            line(threat('air', 75, ['missile']), spawn('missile', 'target')),
            line(money(8000, 'ge'), form(1)),
            line(time('ge', 30), form(0)),
            line(time('lt', 15), save),
            line(threat('ground', 75, ['tank']), spawn('tank', 'target'))
        ],
        solution: [5, 3, 1], miss: [3, 5, 1], why: '戦車の迎え撃ちを編成より上に置いて守りながら、30秒から歩兵の編成に切り替えて押し込みました。'
    },
    {
        id: 'escort', title: '護衛を見分ける', intro: '敵は守りが固く、途中から大きな部隊を送ってくる。',
        foe: stageFoe('fort'), seeds: [10001, 10002, 10003], slots: 3, formations: [BOMBERS],
        cards: [
            line([threat('ground', 100), near('antiAir', false)], spawn('attacker', 'target')),
            line(money(8000, 'ge'), form(0)),
            line(threat('ground', 100), spawn('attacker', 'target')),
            line([threat('ground', 100), near('antiAir', true)], spawn('tank', 'target')),
            line(threat('air', 75, ['missile']), spawn('missile', 'target')),
            line([threat('air', 100), near('antiAir', false)], spawn('missile', 'target'))
        ],
        solution: [4, 3, 1], miss: [3, 4, 1], why: '空を撃てる敵がいる高さに戦車を当てて道を開け、爆撃機の編成を通しました。'
    },
    {
        id: 'rest', title: '休みの使い方', intro: '敵は歩兵の波。お金を分け合えば、守りながら攻められる。',
        foe: stageFoe('wave'), seeds: [1001, 1002, 1003], slots: 3,
        cards: [
            line(always, spawn('missile', 'weakest'), 1),
            line(always, spawn('bomber', 'weakest')),
            line(always, spawn('tank', 'weakest'), 3),
            line(money(3000), save),
            line(always, spawn('infantry', 'weakest'), 1),
            line(always, spawn('missile', 'weakest'), 5)
        ],
        solution: [2, 4, 1], miss: [4, 1, 2], why: '休みの付いた戦車と歩兵を上に置くと、休んでいる間にたまったお金が爆撃機に回ります。'
    },
    {
        id: 'focus', title: '一点突破', intro: '鉄壁の守り。どこに兵器を集めるかで決まる。',
        foe: stageFoe('fort'), seeds: [10001, 10002, 10003], slots: 3,
        cards: [
            line(threat('ground', 50), spawn('tank', 'target')),
            line(always, spawn('infantry', 'weakest'), 0.5),
            line(threat('air', 75), spawn('missile', 'target')),
            line(threat('ground', 50), spawn('tank', 'middle')),
            line(threat('air', 75), spawn('missile', 'random')),
            line(always, spawn('infantry', 'middle'), 0.5)
        ],
        solution: [5, 2, 3], miss: [2, 3, 5], why: '歩兵も戦車も中央に集め、歩兵の列を戦車より上にして途切れさせず、一か所を抜きました。'
    },
    {
        id: 'life', title: '傷を受けたら', intro: '敵の大編隊は強い。守り切れないときの備えも要る。',
        foe: stageFoe('air'), seeds: [6001, 6002, 6003], slots: 3,
        cards: [
            line(life('diff', 'ge', 100), save),
            line(life('own', 'le', 800), spawn('cannon', 'target')),
            line(threat('ground', 75, ['tank']), spawn('tank', 'target')),
            line(life('diff', 'le', 0), spawn('infantry', 'weakest'), 1),
            line(always, save),
            line(threat('air', 75, ['missile']), spawn('missile', 'target'))
        ],
        solution: [2, 3, 1], miss: [3, 1, 2], why: '地上は戦車で止め、リードしていない間は歩兵で攻め、陣地が傷んだら機関砲を足しました。'
    },
    {
        id: 'order', title: '何から迎え撃つ', intro: '敵は空からも地上からも来る。大軍には爆撃機も混じる。',
        foe: stageFoe('boss'), seeds: [12001, 12002, 12003], slots: 3, formations: [STRIKE], arms: HEAVY,
        cards: [
            line(money(7000), save),
            line(money(4000, 'ge'), form(0)),
            line(threat('bomber', 50), spawn('cannon', 'target')),
            line(money(7000, 'ge'), form(0)),
            line(threat('ground', 150), spawn('cannon', 'target')),
            line(always, form(0)),
            line(threat('air', 150), spawn('missile', 'target'))
        ],
        solution: [6, 4, 3], miss: [4, 6, 3], why: '空への備えを地上の迎え撃ちより上に置くと、爆撃機をほとんど通さずに済みます。'
    },
    {
        id: 'count', title: '数えて動く', intro: '囮と本命の相手を、盤の数を見ながら崩す。',
        foe: stageFoe('decoy'), seeds: [5001, 5002, 5003], slots: 3, formations: [SIX, BOMBERS],
        cards: [
            line(count('own', 'tank', 'le', 3), spawn('tank', 'weakest')),
            line(count('enemy', 'all', 'le', 3), form(0)),
            line(money(8000, 'ge'), form(1)),
            line(count('enemy', 'air', 'ge', 2), spawn('missile', 'target')),
            line(count('own', 'tank', 'le', 1), spawn('tank', 'weakest')),
            line(threat('air', 75, ['missile']), spawn('missile', 'target'))
        ],
        solution: [5, 4, 1], miss: [4, 5, 1], why: '戦車を2体だけ保ちながら、敵が3体以下に減った隙に歩兵の編成を出しました。'
    },
    {
        id: 'final', title: '総仕上げ', intro: '迎え撃ちと大軍を組み合わせる相手。4行すべてを使いこなそう。',
        foe: stageFoe('counter'), seeds: [11001, 11002, 11003], slots: 4, formations: [PUSH], arms: PINCER,
        cards: [
            line(time('lt', 30), save),
            line(threat('infantry', 100), spawn('cannon', 'target')),
            line(money(4000, 'ge'), form(0)),
            line(count('own', 'attacker', 'le', 1), spawn('attacker', 'top'), 5),
            line(time('lt', 10), save),
            line(count('own', 'attacker', 'le', 1), spawn('attacker', 'top'), 1),
            line(always, form(0))
        ],
        solution: [1, 4, 2, 3], miss: [4, 2, 3, 1], why: '歩兵を機関砲で止め、最初の10秒はためてから編成を出し、攻撃機を2体まで上端に向かわせました。'
    }
];

export const puzzleById = (id) => PUZZLES.find((p) => p.id === id) ?? null;

// 選んだカード（番号の並び）で組んだ戦術。行の数や重複が合わなければ null
export function buildTactic(puzzle, picks) {
    const valid = picks.length >= 1 && picks.length <= puzzle.slots && new Set(picks).size === picks.length && picks.every((i) => puzzle.cards[i]);
    if (!valid) return null;
    return normalizeTactic({ name: '詰め戦術', rules: picks.map((i) => puzzle.cards[i]), formations: puzzle.formations ?? [], arms: puzzle.arms ?? defaultArms() });
}

// 決まったシードの対戦を全部勝てば正解。games は { seed, won }
export function playPuzzle(puzzle, tactic) {
    const games = puzzle.seeds.map((seed) => ({ seed, won: runBattle({ seed, tactics: [tactic, puzzle.foe] }).winner === 0 }));
    return { games, solved: games.every((g) => g.won) };
}

// ---------- 解いた問題 ----------

export const PUZZLES_KEY = 'thirdforce.puzzles';
export const AHEAD = 3; // 解いた中でいちばん先の、3問先まで選べる

// 解いた問題の id。壊れた値は、ないものとして読む
export function loadSolved() {
    const list = loadJson(PUZZLES_KEY, null)?.done;
    return Array.isArray(list) ? PUZZLES.map((p) => p.id).filter((id) => list.includes(id)) : [];
}

export function markSolved(id) {
    const done = loadSolved();
    if (!puzzleById(id) || done.includes(id)) return;
    saveJson(PUZZLES_KEY, { v: 1, done: [...done, id] });
}

// 選べる問題の数（先頭から）
export function openCount(done) {
    const last = PUZZLES.reduce((max, p, i) => (done.includes(p.id) ? i : max), -1);
    return Math.min(PUZZLES.length, last + 1 + AHEAD);
}
