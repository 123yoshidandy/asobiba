/**
 * 勝ち抜き（ひとり用）：相手の一覧・突破の判定・星・進み具合の保存
 * 相手の戦術は、どれもエディタで作れるルールだけで書く（test/stages.test.js が確かめる）
 * 対戦はステージごとに決まった3つのシードで行う。同じ戦術なら、いつも同じ結果になる
 */

import { defaultArms, normalizeTactic } from './rules.js';
import { runBattle, ENGINE_VERSION } from './battle.js';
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
                line([threat('ground', 50, ['attacker'])], spawn('attacker', 'target')),
                line([chance(30)], spawn('attacker', 'weakest')),
                line([{ k: 'always' }], spawn('bomber', 'weakest'))
            ]
        }
    },
    {
        id: 'decoy', title: '囮と本命', who: 'キツネ中尉',
        quote: 'その歩兵、本当に相手をしていていいのかな？',
        hint: 'たまに来る歩兵は囮で、本命はお金がたまってからの爆撃機の群れ。空への備えを残しつつ、地上を寄ってくる兵器も近くで止めること。',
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
        id: 'tide', seedNo: 7, title: '二段の波', who: 'ウシオ准将',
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


// ---------- 上級編（12人を全員突破すると開く。相手は兵器の強化を使う） ----------

const UPPER = [
    {
        id: 'turn', seedNo: 17, title: '終盤の転換', who: 'クレハ少将',
        quote: '前半は、くれてやってもいい。',
        hint: '40秒までは陣地の前で固く守り、そのあと爆撃機の群れに切り替える。前半に押し込み、終盤には空を撃てる兵器を残そう。',
        tactic: {
            boost: { bomber: { speed: 3 }, cannon: { life: 3 } },
            rules: [
                line([threat('air', 100, ['missile', 'cannon'])], spawn('missile', 'target')),
                line([threat('ground', 75, ['cannon'])], spawn('cannon', 'target')),
                line([time('ge', 40), money('ge', 8000)], form(0), 1),
                line([time('lt', 40), money('ge', 9000)], form(1)),
                line([time('ge', 40), money('ge', 3000)], spawn('infantry', 'weakest'), 1),
                line([{ k: 'always' }], save)
            ],
            arms: { cannon: { advance: 'home' }, missile: { advance: 'home' } },
            formations: [
                mix([['bomber', 5], ['bomber', 35], ['bomber', 65], ['bomber', 95]]),
                mix([['cannon', 10], ['cannon', 30], ['cannon', 50], ['cannon', 70], ['cannon', 90]])
            ]
        }
    },
    {
        id: 'rush', seedNo: 13, title: '止まらない足', who: 'ハヤテ大佐',
        quote: '止めたつもりか？ もう次が来ているぞ。',
        hint: '速くて硬い歩兵が、ロケット砲を2台連れて切れ目なく走り込む。迎え撃ちは早めに並べよう。',
        tactic: {
            boost: { infantry: { life: 3, speed: 3 } },
            rules: [
                line([threat('air', 50, ['missile'])], spawn('missile', 'target')),
                line([threat('rocket', 100, ['rocket'])], spawn('rocket', 'target'), 0.5),
                line([threat('ground', 25, ['cannon'])], spawn('cannon', 'target'), 0.5),
                line([money('ge', 9500)], spawn('infantry', 'weakest'), 3),
                line([threat('infantry', 25)], spawn('cannon', 'target'), 5),
                line([money('ge', 3000)], form(0)),
                line([threat('air', 150, ['missile'])], spawn('missile', 'target'), 3),
                line([threat('infantry', 100)], spawn('cannon', 'target'), 1),
                line([{ k: 'always' }], save)
            ],
            arms: {
                rocket: { keepFrom: 'ground', keepDist: 40 },
                missile: { advance: 'enemyBase', keepFrom: 'ground' }
            },
            formations: [
                mix([['infantry', 5], ['infantry', 20], ['infantry', 35], ['infantry', 50], ['rocket', 65], ['rocket', 80], ['infantry', 95]])
            ]
        }
    },
    {
        id: 'zenith', seedNo: 18, title: '精鋭部隊', who: 'ゼン中将',
        quote: '数はいらぬ。鍛えた兵だけで足りる。',
        hint: '大きくためて、鍛えた戦車と戦闘機を、攻撃機と一緒にまとめて出す。ためる間に攻めるか、出た所を対空と数で囲もう。',
        tactic: {
            boost: { tank: { life: 2, attack: 2 }, fighter: { life: 2 } },
            rules: [
                line([threat('air', 25, ['missile'])], spawn('missile', 'target'), 3),
                line([threat('ground', 150, ['tank','attacker'])], spawn('tank', 'target')),
                line([money('ge', 10000)], form(0), 3),
                line([money('ge', 6000), time('ge', 45)], form(1), 3),
                line([threat('air', 100)], spawn('fighter', 'target'), 5),
                line([threat('infantry', 25, ['cannon'])], spawn('cannon', 'target'), 1),
                line([threat('air', 50, ['missile','fighter'])], spawn('missile', 'target')),
                line([threat('infantry', 150)], spawn('cannon', 'target'), 0.5),
                line([{ k: 'always' }], save)
            ],
            arms: {
                missile: { advance: 'center', keepFrom: 'ground', keepDist: 20 },
                cannon: { keepFrom: 'antiAir' },
                attacker: { keepFrom: 'attacker', keepDist: 20 },
                fighter: { keepFrom: 'antiAir', retreat: { lowLife: 25 } }
            },
            formations: [
                mix([['tank', 15], ['attacker', 30], ['fighter', 50], ['attacker', 70], ['tank', 85]]),
                mix([['fighter', 0], ['infantry', 25], ['fighter', 75], ['infantry', 100]])
            ]
        }
    },
    {
        id: 'mirror', seedNo: 16, title: '空を数える', who: 'ヨミ准将',
        quote: '空に何機いる？ それで、私の手は決まる。',
        hint: 'こちらの空の兵器が2機以上なら対空ミサイル・戦闘機・戦車の隊、1機以下なら攻撃機の隊を出す。空の数で、相手の手を引き出せる。',
        tactic: {
            boost: { attacker: { attack: 2, speed: 2 }, fighter: { attack: 2 } },
            rules: [
                line([{ k: 'count', who: 'enemy', cls: 'air', op: 'ge', n: 2 }, threat('air', 75, ['fighter'])], spawn('fighter', 'target'), 3),
                line([threat('tank', 50, ['attacker'])], spawn('attacker', 'target')),
                line([threat('air', 150, ['missile','fighter'])], spawn('missile', 'target')),
                line([threat('ground', 150, ['tank','attacker'])], spawn('tank', 'target')),
                line([threat('ground', 100, ['cannon'])], spawn('cannon', 'target')),
                line([{ k: 'count', who: 'enemy', cls: 'air', op: 'ge', n: 2 }, money('ge', 5000)], form(1)),
                line([threat('air', 50, ['fighter'])], spawn('fighter', 'target'), 5),
                line([{ k: 'count', who: 'enemy', cls: 'air', op: 'le', n: 1 }, money('ge', 6000)], form(0)),
                line([{ k: 'always' }], save)
            ],
            arms: {
                rocket: { advance: 'center', keepFrom: 'antiAir' },
                missile: { advance: 'enemyBase' },
                cannon: { advance: 'center', keepFrom: 'attacker', keepDist: 40 },
                attacker: { advance: 'enemyBase', keepFrom: 'antiAir', keepDist: 80 },
                fighter: { advance: 'center', keepFrom: 'ground', keepDist: 20 }
            },
            formations: [
                mix([['attacker', 10], ['attacker', 37], ['attacker', 63], ['infantry', 90]]),
                mix([['missile', 15], ['tank', 35], ['fighter', 50], ['tank', 65], ['missile', 85]])
            ]
        }
    },
    {
        id: 'cycle', seedNo: 15, title: '払い戻し', who: 'メグリ大将',
        quote: '下がれば、まるごと戻る。何度でも出直せるのさ。',
        hint: '傷ついた兵器は下がって消え、費用がそのまま戻る。戦車は残り4分の1で下がるので、削ったら逃がさず一気に倒し切ろう。',
        tactic: {
            boost: { tank: { life: 3, speed: 3 } },
            rules: [
                line([threat('air', 100, ['missile'])], spawn('missile', 'target')),
                line([threat('ground', 75, ['tank'])], spawn('tank', 'target')),
                line([money('ge', 7000)], form(0), 1),
                line([money('ge', 2000), chance(10)], spawn('tank', 'weakest'), 1),
                line([{ k: 'always' }], save)
            ],
            arms: {
                infantry: { keepFrom: 'antiAir', keepDist: 40 },
                tank: { retreat: { lowLife: 25 } },
                missile: { retreat: { noTarget: true, lowLife: 50 } },
                attacker: { retreat: { lowLife: 50 } }
            },
            formations: [mix([['tank', 10], ['infantry', 25], ['tank', 50], ['infantry', 75], ['tank', 90]])]
        }
    },
    {
        id: 'sniper', seedNo: 14, title: '射程の壁', who: 'ハルカ総帥',
        quote: 'あと一歩。その一歩が、いちばん遠いの。',
        hint: '射程を伸ばしたロケット砲と対空ミサイルが、下がりながら撃つ。弾切れを誘うか、横に広く攻めよう。',
        tactic: {
            boost: { rocket: { range: 3, attack: 1 }, missile: { range: 2 } },
            rules: [
                line([threat('air', 150, ['missile'])], spawn('missile', 'target')),
                line([threat('ground', 25, ['cannon'])], spawn('cannon', 'target'), 0.5),
                line([threat('ground', 150, ['rocket'])], spawn('rocket', 'target')),
                line([money('ge', 8000)], form(0), 3),
                line([money('ge', 6000), time('ge', 30)], spawn('infantry', 'weakest'), 1),
                line([{ k: 'always' }], save)
            ],
            arms: {
                rocket: { advance: 'center', keepFrom: 'ground', keepDist: 60 },
                missile: { advance: 'center', keepFrom: 'ground', keepDist: 60 }
            },
            formations: [mix([['rocket', 8], ['missile', 22], ['rocket', 36], ['rocket', 64], ['missile', 78], ['rocket', 92]])]
        }
    }
];

export const BASE_COUNT = RAW.length; // 上級編の手前の人数

export const STAGES = [...RAW, ...UPPER].map((s, i) => ({
    ...s,
    no: i + 1,
    seeds: [1, 2, 3].map((k) => (s.seedNo ?? i + 1) * 1000 + k), // seedNo：並びを変えても、対戦の結果が変わらないように決めた番号
    tactic: normalizeTactic({ formations: [], ...s.tactic, name: s.who, arms: arms(s.tactic.arms) })
}));

export const stageById = (id) => STAGES.find((s) => s.id === id) ?? null;

// 同じ相手に続けて突破できなかった回数。突破で 0 に戻る。counts は、開いている間だけの { id: 回数 }
export function countFailures(counts, id, cleared) {
    counts[id] = cleared ? 0 : (counts[id] ?? 0) + 1;
    return counts[id];
}

// ---------- 突破の判定と星 ----------

export const STAR_LINES = 4;   // 星3つ目：全勝を、この行数以内の出撃ルールで
export const STAR_TEXT = ['3戦で2勝して突破', '3戦全勝', `出撃ルール${STAR_LINES}行以内で全勝`];

// 1ステージの3戦。こちらは席0。同じ戦術なら同じ結果になる
export function judge(stage, tactic, engine = ENGINE_VERSION) {
    const games = stage.seeds.map((seed) => {
        const battle = runBattle({ seed, tactics: [tactic, stage.tactic], engine });
        return { seed, winner: battle.winner, win: battle.winner === 0, time: battle.time, life: battle.sides.map((s) => s.life) };
    });
    const wins = games.filter((g) => g.win).length;
    const cleared = wins >= 2;
    const sweep = wins === games.length;
    const stars = Number(cleared) + Number(sweep) + Number(sweep && tactic.rules.length <= STAR_LINES);
    return { engine, games, wins, cleared, sweep, stars };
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
    // ほかの窓で進めた分を消さないように、書く直前の保存と合わせる
    for (const [key, n] of Object.entries(loadProgress())) next[key] = Math.max(n, next[key] ?? 0);
    saveJson(PROGRESS_KEY, { v: 1, stars: next });
    return next;
}

// 12人の全員を突破したか（上級編が開く）
export const upperOpen = (progress) => STAGES.slice(0, BASE_COUNT).every((s) => progress[s.id]);
export const allCleared = (progress) => STAGES.every((s) => progress[s.id]);

// 並びを変える前に開いていた相手を閉じないための決まり：前の並びで1つ手前だった相手を突破していても開く
const ALSO_AFTER = { tide: 'air', charge: 'tide', mirror: 'rush' };
const OLD_UPPER_FIRST = 'rush'; // 前の並びの上級編の1人目

// 最初のステージと、前のステージを突破したステージ（一度突破したステージは、いつでも）に挑める。上級編は、12人の全員の突破が要る
export const isOpen = (progress, index) => {
    const id = STAGES[index]?.id;
    if (progress[id]) return true;
    if (index >= BASE_COUNT && !upperOpen(progress)) return false;
    return index === 0 || index === BASE_COUNT || id === OLD_UPPER_FIRST
        || Boolean(progress[STAGES[index - 1]?.id] || progress[ALSO_AFTER[id]]);
};
export const totalStars = (progress) => Object.values(progress).reduce((sum, n) => sum + n, 0);
