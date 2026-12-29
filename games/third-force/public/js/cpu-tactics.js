/**
 * 組み込みの戦術と、CPU の戦術。どれもエディタで作れる形のルールで書いてある（組み込みは写して直せる）
 * やさしい＝random、ふつう＝sample、組み込みの「攻め」＝offense は、原作の JS の戦術3本をルールに書き直したもの
 * CPU の「つよい」は、「攻め」を直した専用の戦術（STRONG）。組み込みの「攻め」は、共有コード・一覧・前の記録が使うので変えない
 * 守りは、ルールで足した型（ロケット砲とミサイルで中央を守り、お金がたまったら戦車で守った歩兵を送る）。
 * CPU の強さの段階には入れない（つよいの攻めと引き分けが多く、段階の差にならない）。組み込みの戦術の一覧にだけ残す
 * 強さの id は戦術の id のまま（random・sample・offense）。保存コードやテストが戦術の id を使っているので、easy・normal・strong には改めない
 */

import { defaultArms, normalizeTactic } from './rules.js';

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
const money = (op, n) => ({ k: 'money', op, n });
const threat = (cls, dist, unless = []) => ({ k: 'threat', cls, dist, unless });
const chance = (n) => ({ k: 'chance', n });
const row = (types, ys) => types.map((type, i) => ({ type, y: ys[i] }));
const EDGES = [0, 7, 14, 21, 79, 86, 93, 100];
const CORNERS = [0, 7, 93, 100];

const RAW = {
    random: {
        name: 'ランダム',
        rules: [
            line([money('lt', 2000)], save),
            line([{ k: 'always' }], spawn('random', 'random'))
        ],
        arms: arms()
    },
    sample: {
        name: 'サンプル',
        rules: [
            line([money('lt', 4000)], save),
            line([threat('air', 100, ['missile'])], spawn('missile', 'target')),
            line([threat('ground', 100, ['tank'])], spawn('tank', 'target')),
            line([chance(10)], spawn('random', 'random')),
            line([chance(20)], spawn('infantry', 'random'))
        ],
        arms: arms()
    },
    offense: {
        name: '攻め',
        rules: [
            line([money('lt', 2000)], save),
            line([threat('air', 50, ['missile'])], spawn('missile', 'target')),
            line([threat('ground', 50, ['tank', 'attacker']), { k: 'near', cls: 'antiAir', has: true }], spawn('tank', 'target')),
            line([threat('ground', 50, ['tank', 'attacker'])], spawn('attacker', 'target')),
            line([money('ge', 10500), chance(60)], { k: 'formation', i: 0 }),
            line([money('ge', 10500), chance(50)], { k: 'formation', i: 1 }),
            line([money('ge', 10500)], { k: 'formation', i: 2 })
        ],
        arms: arms({
            tank: { keepFrom: 'attacker', keepDist: 60 },
            rocket: { keepFrom: 'ground', keepDist: 60 },
            attacker: { keepFrom: 'antiAir', keepDist: 60, retreat: { noTarget: true } },
            missile: { retreat: { noTarget: true } },
            fighter: { retreat: { noTarget: true } }
        }),
        formations: [
            row(['tank', 'rocket', 'tank', 'rocket', 'rocket', 'tank', 'rocket', 'tank'], EDGES),
            row(['missile', 'missile', 'missile', 'missile'], CORNERS),
            row(['infantry', 'infantry', 'infantry', 'infantry'], CORNERS)
        ]
    },
    defense: {
        name: '守り',
        rules: [
            line([threat('air', 75, ['missile', 'cannon'])], spawn('missile', 'target')),
            line([threat('ground', 100, ['rocket'])], spawn('rocket', 'target')),
            line([money('ge', 7000)], { k: 'formation', i: 0 }),
            line([money('lt', 7000)], save)
        ],
        arms: arms({
            rocket: { advance: 'center', keepFrom: 'ground', keepDist: 40 },
            missile: { advance: 'center' },
            tank: { keepFrom: 'rocket', keepDist: 60 }
        }),
        formations: [
            row(['infantry', 'tank', 'infantry', 'tank', 'infantry'], [30, 40, 50, 60, 70])
        ]
    }
};

// 強さの並び（cpu-match の勝率で確かめた順）。タイトル画面の「相手」もこの順。やさしい・ふつう・つよいの3つだけ
export const CPU_LEVELS = [
    { id: 'random', label: 'やさしい' },
    { id: 'sample', label: 'ふつう' },
    { id: 'offense', label: 'つよい' }
];
// 組み込みの戦術の一覧（強さの3つと、強さに入れない守り）
export const BUILTIN_LIST = [...CPU_LEVELS, { id: 'defense', label: '守り' }];

export const BUILTIN = Object.fromEntries(Object.entries(RAW).map(([id, raw]) => [id, normalizeTactic(raw)]));

// CPU の「つよい」：「攻め」に、敵の航空機へ戦闘機を出す行を足し（2行目）、ロケット砲の間合いを 60→40、戦車は体力25%で退却にした
const STRONG = (() => {
    const tactic = structuredClone(RAW.offense);
    tactic.rules.splice(1, 0, line([money('ge', 5000), threat('air', 150, ['fighter', 'missile'])], spawn('fighter', 'target')));
    tactic.arms.rocket.keepDist = 40;
    tactic.arms.tank.retreat.lowLife = 25;
    return normalizeTactic(tactic);
})();

// 名前を変えた戦術の前の id（保存した設定や、遊びかけの部屋の設定に残っている）を、今の id に読み替える
const RENAMED = { kazuki: 'offense' };
export const cpuId = (id) => RENAMED[id] ?? id;

export const builtinTactic = (id) => structuredClone(BUILTIN[cpuId(id)] ?? BUILTIN.sample);

// 旧い強さの id（保存した設定・遊びかけの部屋の設定）を今の3段階の id に読み替える。守りは つよい に畳んだ
const LEGACY_LEVELS = { kazuki: 'offense', defense: 'offense', easy: 'random', normal: 'sample', strong: 'offense', hard: 'offense', expert: 'offense' };
export const isKnownLevel = (id) => CPU_LEVELS.some((l) => l.id === id) || Object.hasOwn(LEGACY_LEVELS, id);
export const normalizeLevel = (id) => (CPU_LEVELS.some((l) => l.id === id) ? id : (Object.hasOwn(LEGACY_LEVELS, id) ? LEGACY_LEVELS[id] : 'sample'));
// CPU の相手の戦術（強さの id から）
export const cpuTactic = (level) => {
    const id = normalizeLevel(level);
    return id === 'offense' ? structuredClone(STRONG) : builtinTactic(id);
};
// その強さの CPU が使ってきた戦術（今のものと前のもの）。前の版の記録の相手も、同じ強さに見分ける
export const cpuTacticsOf = (level) => (normalizeLevel(level) === 'offense' ? [cpuTactic(level), builtinTactic('offense')] : [cpuTactic(level)]);
