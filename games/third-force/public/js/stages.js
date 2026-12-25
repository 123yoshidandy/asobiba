/**
 * 勝ち抜き（ひとり用）：相手の一覧・突破の判定・星・進み具合の保存
 * 相手の戦術は、どれもエディタで作れるルールだけで書く（test/stages.test.js が確かめる）
 * 対戦はステージごとに決まった3つのシードで行う。同じ戦術なら、いつも同じ結果になる
 */

import { defaultArms, normalizeTactic } from './rules.js';
import { runBattle } from './battle.js';
import { loadJson, saveJson } from './safe-storage.js';

// ---------- 戦術を短く書く道具 ----------

const arms = (changes = {}) => {
    const base = defaultArms();
    for (const [type, change] of Object.entries(changes)) {
        base[type] = { ...base[type], ...change, retreat: { ...base[type].retreat, ...(change.retreat ?? {}) } };
    }
    return base;
};
const line = (when, act, wait = 0) => ({ on: true, when, act, wait });
const save = { k: 'save' };
const spawn = (unit, at) => ({ k: 'spawn', unit, at });
const form = (i) => ({ k: 'formation', i });
const money = (op, n) => ({ k: 'money', op, n });
const threat = (cls, dist, unless = []) => ({ k: 'threat', cls, dist, unless });
const near = (cls, has = true) => ({ k: 'near', cls, has });
const chance = (n) => ({ k: 'chance', n });
const time = (op, n) => ({ k: 'time', op, n });
const row = (type, ys) => ys.map((y) => ({ type, y }));
const mix = (pairs) => pairs.map(([type, y]) => ({ type, y }));

// ---------- 相手（弱い順） ----------

const RAW = [
    {
        id: 'wave', title: '歩兵の波', who: 'ナミ伍長',
        quote: '数こそ力！ 並んで進めば、だれかは着く。',
        hint: '歩兵しか出さない。歩兵は弱くて射程が短いので、何かを出し続けるだけでも押し返せる。',
        tactic: {
            rules: [
                line([money('lt', 2000)], save),
                line([{ k: 'always' }], form(0))
            ],
            formations: [row('infantry', [20, 40, 60, 80])]
        }
    },
    {
        id: 'edge', title: '端から忍び込む', who: 'ハジ軍曹',
        quote: '真ん中ばかり見ていると、足もとをすくうぞ。',
        hint: '歩兵と戦車が、上端と下端だけを進んでくる。迎え撃ちは「対象の高さ」に出すと外れない。',
        tactic: {
            rules: [
                line([money('lt', 3000)], save),
                line([chance(30)], form(1)),
                line([{ k: 'always' }], form(0))
            ],
            formations: [row('infantry', [0, 7, 93, 100]), row('tank', [3, 97])]
        }
    },
    {
        id: 'wall', title: '戦車の壁', who: 'カベ曹長',
        quote: '壊せるものなら壊してみろ。横一列だ。',
        hint: '戦車の後ろに歩兵が続く。戦車も歩兵も空を撃てない。',
        tactic: {
            rules: [
                line([money('lt', 4000)], save),
                line([{ k: 'always' }], form(0))
            ],
            formations: [mix([['tank', 20], ['tank', 50], ['tank', 80], ['infantry', 35], ['infantry', 65]])]
        }
    },
    {
        id: 'sky', title: '空からの速攻', who: 'ハヤテ少尉',
        quote: '地面を這っている間に、片づけてあげる。',
        hint: '攻撃機と爆撃機が次々に来る。空を撃てる兵器を早めに用意しよう。',
        tactic: {
            rules: [
                line([money('lt', 2000)], save),
                line([threat('air', 75, ['fighter'])], spawn('fighter', 'target')),
                line([threat('ground', 50, ['attacker'])], spawn('attacker', 'target')),
                line([chance(30)], spawn('attacker', 'weakest')),
                line([{ k: 'always' }], spawn('bomber', 'weakest'))
            ]
        }
    },
    {
        id: 'decoy', title: '囮と本命', who: 'キツネ中尉',
        quote: 'その歩兵、本当に相手をしていていいのかな？',
        hint: 'たまに来る歩兵は囮。お金がたまると爆撃機の群れが来る。空への備えを残しておくこと。',
        tactic: {
            rules: [
                line([threat('rocket', 50, ['attacker'])], spawn('attacker', 'weakest'), 1),
                line([threat('rocket', 150)], spawn('cannon', 'target'), 1),
                line([threat('air', 50, ['missile'])], spawn('missile', 'target')),
                line([money('ge', 8000)], form(1)),
                line([threat('ground', 75, ['cannon'])], spawn('cannon', 'target')),
                line([money('ge', 7500), chance(5)], form(0), 3),
                line([{ k: 'always' }], save)
            ],
            arms: {
                infantry: { keepFrom: 'antiAir', keepDist: 60 }
            },
            formations: [
                mix([['infantry', 40], ['infantry', 50], ['infantry', 60]]),
                mix([['bomber', 0], ['cannon', 17], ['bomber', 33], ['bomber', 50], ['bomber', 67], ['bomber', 83], ['bomber', 100]])
            ]
        }
    },
    {
        id: 'air', title: '制空権', who: 'ソラ中佐',
        quote: '空を取った者が、戦いを取る。',
        hint: '攻撃機・戦闘機・爆撃機の大編隊。こちらの出した兵器に合わせて、空と地上の両方で迎え撃ってくる。',
        tactic: {
            rules: [
                line([threat('infantry', 25)], spawn('cannon', 'target'), 0.5),
                line([money('ge', 8000), chance(50)], form(0)),
                line([threat('attacker', 100, ['bomber'])], spawn('cannon', 'target'), 3),
                line([threat('air', 100, ['missile','fighter'])], spawn('fighter', 'target')),
                line([threat('air', 150)], spawn('missile', 'random'), 3),
                line([threat('ground', 25, ['cannon','attacker'])], spawn('attacker', 'target')),
                line([time('ge', 55)], spawn('missile', 'target'), 1),
                line([threat('rocket', 150)], spawn('attacker', 'target'), 3),
                line([money('ge', 8000)], form(1)),
                line([threat('tank', 25)], spawn('fighter', 'random'), 0.5),
                line([threat('cannon', 25, ['bomber'])], spawn('missile', 'target'), 1),
                line([{ k: 'always' }], save)
            ],
            arms: {
                attacker: { keepFrom: 'antiAir', keepDist: 40 }
            },
            formations: [
                mix([['attacker', 0], ['attacker', 17], ['bomber', 33], ['fighter', 50], ['attacker', 67], ['bomber', 83], ['fighter', 100]]),
                mix([['bomber', 0], ['bomber', 33], ['bomber', 66], ['bomber', 100]])
            ]
        }
    },
    {
        id: 'tide', title: '二段の波', who: 'ウシオ准将',
        quote: '寄せては返す。次の波は、もっと重い。',
        hint: '20秒まではため、45秒まではロケット砲の列、そのあとは戦車と歩兵。時間の条件で備えを切り替えよう。',
        tactic: {
            rules: [
                line([threat('air', 75, ['missile'])], spawn('missile', 'target')),
                line([threat('tank', 50, ['bomber'])], spawn('attacker', 'target')),
                line([threat('ground', 75, ['infantry'])], spawn('rocket', 'weakest'), 0.5),
                line([threat('ground', 25, ['infantry'])], spawn('attacker', 'random'), 0.5),
                line([time('lt', 20)], save),
                line([threat('ground', 25, ['tank'])], spawn('tank', 'target')),
                line([time('lt', 45), money('ge', 6000)], form(0)),
                line([time('lt', 45)], save),
                line([money('ge', 8000)], form(1)),
                line([{ k: 'always' }], save)
            ],
            arms: {
                infantry: { keepFrom: 'attacker', keepDist: 80 },
                rocket: { keepFrom: 'ground', keepDist: 40 }
            },
            formations: [
                mix([['rocket', 0], ['rocket', 33], ['rocket', 67], ['rocket', 100]]),
                mix([['infantry', 0], ['tank', 20], ['infantry', 40], ['tank', 60], ['infantry', 80], ['infantry', 100]])
            ]
        }
    },
    {
        id: 'charge', seedNo: 9, title: 'ためて一気に', who: 'タメ少佐',
        quote: '……まだだ。まだ出さない。',
        hint: 'お金をためて歩兵と攻撃機の編隊を出す。70秒を過ぎると歩兵を次々に送り込むので、終盤の備えも忘れずに。',
        tactic: {
            rules: [
                line([time('ge', 70)], spawn('infantry', 'random'), 0.5),
                line([threat('air', 50, ['missile','fighter'])], spawn('missile', 'target')),
                line([threat('attacker', 100, ['attacker'])], spawn('attacker', 'weakest')),
                line([time('ge', 70)], spawn('infantry', 'target'), 3),
                line([threat('ground', 75, ['tank'])], spawn('tank', 'target')),
                line([time('ge', 25)], spawn('rocket', 'weakest'), 3),
                line([threat('ground', 75, ['bomber'])], spawn('tank', 'random'), 1),
                line([time('ge', 30)], spawn('cannon', 'target'), 3),
                line([money('ge', 11000)], form(0)),
                line([threat('ground', 75, ['fighter'])], spawn('attacker', 'weakest')),
                line([money('ge', 7000), time('ge', 15)], form(1)),
                line([{ k: 'always' }], save)
            ],
            arms: {
                infantry: { keepFrom: 'antiAir', keepDist: 60 },
                rocket: { keepFrom: 'ground', keepDist: 60 },
                missile: { advance: 'home' },
                attacker: { advance: 'center', keepFrom: 'antiAir', keepDist: 40 }
            },
            formations: [
                mix([['infantry', 0], ['infantry', 33], ['attacker', 67], ['infantry', 100]]),
                mix([['attacker', 0], ['attacker', 33], ['attacker', 67], ['attacker', 100]])
            ]
        }
    },
    {
        id: 'fort', seedNo: 10, title: '鉄壁の守り', who: 'イワオ大佐',
        quote: '守りきれば、負けはない。',
        hint: 'こちらが近づくと手厚く迎え撃ち、25秒からは爆撃機の混じる部隊を送る。薄い所を突くか、数で押し切ろう。',
        tactic: {
            rules: [
                line([threat('air', 75, ['missile'])], spawn('missile', 'target')),
                line([threat('ground', 100, ['cannon']), near('antiGround', false)], spawn('cannon', 'target')),
                line([threat('tank', 75)], spawn('bomber', 'target'), 3),
                line([threat('ground', 75, ['tank'])], spawn('tank', 'target')),
                line([money('ge', 1000), time('ge', 25)], form(0)),
                line([{ k: 'always' }], save)
            ],
            arms: {
                tank: { advance: 'home' },
                missile: { advance: 'enemyBase', keepFrom: 'ground', keepDist: 20 },
                cannon: { advance: 'home' }
            },
            formations: [
                mix([['bomber', 0], ['infantry', 20], ['infantry', 40], ['missile', 60], ['bomber', 80], ['infantry', 100]])
            ]
        }
    },
    {
        id: 'range', seedNo: 8, title: '遠くからの射撃', who: 'トオミ大尉',
        quote: '近づけるものなら、どうぞ。',
        hint: '射程40のロケット砲と対空ミサイルが並び、機関砲が続く。弾には限りがある。一度に多くの的を出して撃たせ切ろう。',
        tactic: {
            rules: [
                line([threat('air', 100, ['missile'])], spawn('missile', 'target')),
                line([threat('ground', 100, ['rocket'])], spawn('rocket', 'target')),
                line([threat('cannon', 75, ['missile'])], spawn('missile', 'weakest'), 0.5),
                line([threat('bomber', 50)], spawn('cannon', 'target'), 0.5),
                line([money('ge', 8000)], form(1)),
                line([money('ge', 4500)], form(2)),
                line([threat('tank', 100, ['infantry'])], spawn('cannon', 'target')),
                line([money('ge', 4000), chance(5)], form(0), 5),
                line([{ k: 'always' }], save)
            ],
            arms: {
                rocket: { advance: 'center', keepFrom: 'ground', keepDist: 40 },
                missile: { advance: 'center', keepFrom: 'air', keepDist: 40 }
            },
            formations: [
                mix([['rocket', 25], ['missile', 50], ['rocket', 75]]),
                mix([['infantry', 0], ['rocket', 15], ['infantry', 30], ['infantry', 70], ['rocket', 85], ['infantry', 100]]),
                mix([['cannon', 0], ['cannon', 14], ['cannon', 29], ['cannon', 43], ['cannon', 57], ['infantry', 71], ['cannon', 86], ['infantry', 100]])
            ]
        }
    },
    {
        id: 'counter', title: '見てから返す', who: 'カガミ少将',
        quote: 'あなたの手は、そのまま弱点になる。',
        hint: '出した兵器に合わせて返してくる。同じ兵種を続けず、地上と空を混ぜて押そう。',
        tactic: {
            rules: [
                line([threat('infantry', 25)], spawn('attacker', 'target'), 0.5),
                line([threat('infantry', 50)], spawn('cannon', 'target')),
                line([threat('air', 50)], spawn('missile', 'target')),
                line([threat('ground', 100, ['tank','attacker']), near('antiAir')], spawn('tank', 'target')),
                line([threat('bomber', 150)], spawn('cannon', 'target')),
                line([threat('infantry', 100)], spawn('rocket', 'target'), 1),
                line([money('ge', 7000)], form(2)),
                line([money('ge', 7000), chance(50)], form(0)),
                line([threat('ground', 50, ['tank','attacker'])], spawn('attacker', 'target')),
                line([money('ge', 7000)], form(1))
            ],
            arms: {
                tank: { keepFrom: 'attacker', keepDist: 60 },
                missile: { retreat: { noTarget: true } },
                attacker: { advance: 'center', keepFrom: 'air', keepDist: 20, retreat: { noTarget: true } }
            },
            formations: [
                mix([['tank', 0], ['infantry', 17], ['infantry', 33], ['rocket', 50], ['rocket', 67], ['rocket', 83], ['infantry', 100]]),
                mix([['bomber', 0], ['missile', 25], ['missile', 50], ['bomber', 75], ['missile', 100]]),
                mix([['infantry', 0], ['bomber', 14], ['bomber', 29], ['infantry', 43], ['bomber', 57], ['bomber', 71], ['infantry', 86], ['infantry', 100]])
            ]
        }
    },
    {
        id: 'boss', title: '総合力', who: 'ミカド元帥',
        quote: 'ここまで来たか。では、全軍で相手をしよう。',
        hint: '迎え撃ちも大軍もそろえ、終盤はさらに増える。負けた理由を読んで、1行ずつ直そう。',
        tactic: {
            rules: [
                line([time('ge', 70)], spawn('cannon', 'target'), 3),
                line([money('lt', 2000)], save),
                line([threat('infantry', 100)], spawn('cannon', 'target')),
                line([threat('tank', 50)], spawn('missile', 'random')),
                line([threat('air', 100, ['missile'])], spawn('missile', 'target')),
                line([threat('cannon', 25, ['bomber'])], spawn('fighter', 'random'), 1),
                line([threat('cannon', 100)], spawn('tank', 'weakest'), 3),
                line([time('ge', 65)], spawn('tank', 'weakest'), 3),
                line([threat('ground', 100, ['tank','attacker'])], spawn('attacker', 'target')),
                line([money('ge', 10500), chance(50)], form(0)),
                line([threat('infantry', 100)], spawn('infantry', 'target'), 1),
                line([money('ge', 10500)], form(1))
            ],
            arms: {
                tank: { keepFrom: 'attacker', keepDist: 60 },
                rocket: { advance: 'enemyBase', keepFrom: 'ground', keepDist: 60 },
                missile: { retreat: { noTarget: true } },
                cannon: { keepFrom: 'attacker', keepDist: 40 },
                attacker: { keepFrom: 'antiAir', keepDist: 60, retreat: { noTarget: true } },
                fighter: { retreat: { noTarget: true } },
                bomber: { keepFrom: 'antiAir', keepDist: 60 }
            },
            formations: [
                mix([['infantry', 0], ['infantry', 14], ['infantry', 29], ['rocket', 43], ['infantry', 57], ['rocket', 71], ['infantry', 86], ['rocket', 100]]),
                mix([['bomber', 0], ['rocket', 50], ['rocket', 100]])
            ]
        }
    }
];

export const STAGES = RAW.map((s, i) => ({
    ...s,
    no: i + 1,
    seeds: [1, 2, 3].map((k) => (s.seedNo ?? i + 1) * 1000 + k), // seedNo：並びを変えても、対戦の結果が変わらないように決めた番号
    tactic: normalizeTactic({ formations: [], ...s.tactic, name: s.who, arms: arms(s.tactic.arms) })
}));

export const stageById = (id) => STAGES.find((s) => s.id === id) ?? null;

// ---------- 突破の判定と星 ----------

export const STAR_LINES = 4;   // 星3つ目：全勝を、この行数以内の出撃ルールで
export const STAR_TEXT = ['3戦で2勝して突破', '3戦全勝', `出撃ルール${STAR_LINES}行以内で全勝`];

// 1ステージの3戦。こちらは席0。同じ戦術なら同じ結果になる
export function judge(stage, tactic) {
    const games = stage.seeds.map((seed) => {
        const battle = runBattle({ seed, tactics: [tactic, stage.tactic] });
        return { seed, winner: battle.winner, win: battle.winner === 0, time: battle.time, life: battle.sides.map((s) => s.life) };
    });
    const wins = games.filter((g) => g.win).length;
    const cleared = wins >= 2;
    const sweep = wins === games.length;
    const stars = Number(cleared) + Number(sweep) + Number(sweep && tactic.rules.length <= STAR_LINES);
    return { games, wins, cleared, sweep, stars };
}

// ---------- 進み具合 ----------

export const PROGRESS_KEY = 'thirdforce.stages';

// { ステージの id: 星の数（1〜3） }。突破したステージだけを持つ。壊れた値は、ないものとして読む
export function loadProgress() {
    const saved = loadJson(PROGRESS_KEY, null);
    const stars = saved && typeof saved === 'object' && saved.stars && typeof saved.stars === 'object' ? saved.stars : {};
    return Object.fromEntries(STAGES.filter((s) => [1, 2, 3].includes(stars[s.id])).map((s) => [s.id, stars[s.id]]));
}

// 結果を足して保存する（星は多い方を残す。突破できなかった結果は、何も変えない）
export function recordStage(progress, id, stars) {
    if (!stageById(id) || !(stars > (progress[id] ?? 0))) return progress;
    const next = { ...progress, [id]: Math.min(3, stars) };
    saveJson(PROGRESS_KEY, { v: 1, stars: next });
    return next;
}

// 最初のステージと、前のステージを突破したステージ（一度突破したステージは、いつでも）に挑める
export const isOpen = (progress, index) => index === 0 || Boolean(progress[STAGES[index]?.id] || progress[STAGES[index - 1]?.id]);
export const totalStars = (progress) => Object.values(progress).reduce((sum, n) => sum + n, 0);
