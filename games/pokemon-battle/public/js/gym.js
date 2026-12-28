/**
 * ジムめぐり（ひとり用の道のり）：相手の一覧と、進み具合の保存
 * ジム8人 → 四天王4人 → チャンピオン。勝つと次が開き、突破した相手とは何度でも戦える
 * 相手の手持ちは決まっている。対戦そのものは普通の対戦と同じ（game.options.gym に相手の番号を残すだけ）
 * 星は3つ：勝つ・keep 体以上残して勝つ・turns ターン以内に勝つ（別々の対戦で取ってもよい）
 */

import { MAPS2, TEAM_SIZE } from './data.js';
import { pickItems } from './traits.js';
import { loadJson, saveJson } from './safe-storage.js';

export const PROGRESS_KEY = 'pokemon-battle.gym';
const R = (...list) => list.map(([cond, act]) => ({ cond, act }));
const STANDARD = R(['lowHp', 'heal'], ['inRange', 'weakest'], ['always', 'nearest']);
const AMBUSH = R(['lowHp', 'kite'], ['inRange', 'weakest'], ['always', 'nearest']);
const TRICK = R(['lowHp', 'heal'], ['inRange', 'support'], ['always', 'nearest']);
const RANGED = R(['adjacent', 'kite'], ['inRange', 'kite'], ['always', 'nearest']);

const mapOf = (name) => MAPS2.findIndex(m => m.name === name);

// team：[ポケモン, [技4つ], 戦術ルール]。holds は持ち物を持つ数（先頭から。難しさの調整）
const gym = (id, rank, name, title, quote, theme, level, map, turns, keep, rules, team, holds = TEAM_SIZE) => ({
    id, rank, name, title, quote, theme, level, map: mapOf(map), turns, keep,
    // 持ち物は、おすすめを重ならないように持たせる
    team: ((items) => team.map(([species, moves, own], n) => ({ id: species, moves: moves.split(' '), rules: (own ?? rules).map(r => ({ ...r })), item: n < holds ? items[n] : null })))(pickItems(team.map(t => t[0])))
});

export const GYMS = [
    gym('g1', 'ジム1', 'ワカバ', 'くさの番人', '根っこは、あせらない。', 'フシギバナとジュカインがいる。くさの2匹には、ほのお・ひこう・こおりがよく効く。', 'normal', 'くさはら', 7, 4, STANDARD, [
        ['venusaur', 'energyball sludgebomb earthpower synthesis'],
        ['sceptile', 'energyball leafblade dragonpulse toxic'],
        ['pikachu', 'thunderbolt wildcharge irontail thunderwave'],
        ['mimikyu', 'shadowclaw playrough brickbreak swordsdance'],
        ['scizor', 'xscissor wingattack brickbreak roost'],
        ['sylveon', 'moonblast hypervoice shadowball protect']
    ]),
    gym('g2', 'ジム2', 'コノハ', 'やぶの狩人', '草の中の私を、当てられる？', '草むらで待ちぶせる。草むらの相手には当たりにくいので、必ず当たる技か、手数で。', 'normal', 'しつげん', 6, 4, AMBUSH, [
        ['mimikyu', 'playrough shadowclaw zenheadbutt swordsdance'],
        ['weavile', 'iciclecrash nightslash brickbreak swordsdance'],
        ['sceptile', 'energyball leafblade focusblast swordsdance'],
        ['scizor', 'xscissor ironhead brickbreak swordsdance'],
        ['garchomp', 'dragonclaw earthquake firefang protect'],
        ['gengar', 'shadowball sludgebomb focusblast willowisp']
    ]),
    gym('g3', 'ジム3', 'イワオ', 'いわ山の石工', '崖の上は、わしの庭だ。', 'かたい体で高台に立つ。いわのポケモンは、みず・くさで攻めるとよい。', 'normal', 'いわば', 8, 4, STANDARD, [
        ['golem', 'earthquake rockslide stoneedge irondefense'],
        ['tyranitar', 'stoneedge crunch rockslide dragondance'],
        ['machamp', 'crosschop rockslide brickbreak bulkup'],
        ['metagross', 'meteormash zenheadbutt earthquake irondefense'],
        ['snorlax', 'bodyslam earthquake crunch curse'],
        ['garchomp', 'dragonclaw earthquake stoneedge protect']
    ]),
    gym('g4', 'ジム4', 'ライカ', 'しびれの踊り手', '足が止まれば、こっちの番。', 'でんじはで足を止め、かみなりをねらう。じめんと、でんきタイプはまひしにくい。', 'strong', 'かわべ', 12, 4, TRICK, [
        ['jolteon', 'thunderbolt shadowball thunder thunderwave'],
        ['pikachu', 'thunderbolt thunder irontail thunderwave'],
        ['gyarados', 'waterfall crunch icefang thunderwave'],
        ['snorlax', 'bodyslam earthquake crunch protect'],
        ['dragonite', 'dragonclaw thunderpunch wingattack roost'],
        ['tyranitar', 'stoneedge crunch earthquake thunderwave']
    ], 0),
    gym('g5', 'ジム5', 'ソラミ', 'たかみの射手', '遠くから、ゆっくりどうぞ。', '高台から射程の長い技を撃つ。高台を先に取るか、足の速いポケモンで詰める。', 'strong', 'たかだい', 11, 3, RANGED, [
        ['alakazam', 'psychic shadowball dazzlinggleam recover'],
        ['gengar', 'shadowball sludgebomb focusblast willowisp'],
        ['blastoise', 'surf icebeam darkpulse protect'],
        ['sylveon', 'moonblast hypervoice shadowball calmmind'],
        ['lapras', 'blizzard thunder surf protect'],
        ['pikachu', 'thunder thunderbolt irontail nastyplot']
    ], 0),
    gym('g6', 'ジム6', 'ナギサ', 'みずうみの守り手', '波は、引いてまた来る。', 'みずタイプが水場を自由に泳ぐ。でんき・くさが効く。', 'strong', 'みずうみ', 11, 3, STANDARD, [
        ['blastoise', 'surf icebeam darkpulse protect'],
        ['gyarados', 'waterfall crunch icefang dragondance'],
        ['lapras', 'surf icebeam thunder toxic'],
        ['golem', 'earthquake rockslide firepunch toxic'],
        ['pikachu', 'thunderbolt wildcharge irontail thunderwave'],
        ['sylveon', 'moonblast shadowball hypervoice protect']
    ], 0),
    gym('g7', 'ジム7', 'トワ', 'ねばりの薬師', 'たおれなければ、負けないの。', '回復とまもる、どくどくで長引かせる。能力を上げて一気に押すか、ねらいを1体にしぼる。', 'strong', 'もり', 14, 3, STANDARD, [
        ['sylveon', 'moonblast hypervoice shadowball calmmind'],
        ['venusaur', 'energyball sludgebomb toxic synthesis'],
        ['alakazam', 'psychic shadowball calmmind recover'],
        ['snorlax', 'bodyslam crunch curse protect'],
        ['scizor', 'xscissor ironhead brickbreak roost'],
        ['blissey', 'hypervoice flamethrower thunderbolt recover']
    ]),
    gym('g8', 'ジム8', 'ゴウ', '舞いの武人', '舞えば舞うほど、強くなる。', '能力を上げてから突っこんでくる。上げた力は少しずつ戻るので、受け流すか、先にたおす。', 'strong', 'たかだい', 11, 3, TRICK, [
        ['machamp', 'crosschop rockslide thunderpunch bulkup'],
        ['golem', 'earthquake stoneedge firepunch irondefense'],
        ['blastoise', 'surf icebeam darkpulse protect'],
        ['tyranitar', 'stoneedge crunch earthquake dragondance'],
        ['lucario', 'aurasphere flashcannon dragonpulse nastyplot'],
        ['gyarados', 'waterfall crunch earthquake dragondance']
    ], 2),
    gym('e1', '四天王1', 'クレハ', '毒と火の使い', 'じわじわ効くのが、好きなの。', 'やけどとどくを重ねてくる。どく・はがね・ほのおは、かかりにくい。', 'strong', 'しつげん', 12, 3, TRICK, [
        ['venusaur', 'energyball sludgebomb earthpower synthesis'],
        ['mimikyu', 'playrough shadowclaw zenheadbutt swordsdance'],
        ['golem', 'earthquake stoneedge firepunch toxic'],
        ['gardevoir', 'psychic moonblast thunderbolt willowisp'],
        ['blastoise', 'surf icebeam darkpulse protect'],
        ['lapras', 'surf icebeam thunder toxic']
    ]),
    gym('e2', '四天王2', 'リュウゲン', '竜の長老', '竜の前では、みな等しい。', '竜を先頭にした大型の6体。こおりが効く相手が多く、竜にはフェアリー・ドラゴンも効く。', 'strong', 'いわば', 12, 3, STANDARD, [
        ['dragonite', 'dragonclaw earthquake thunderpunch dragondance'],
        ['garchomp', 'dragonclaw earthquake stoneedge swordsdance'],
        ['snorlax', 'bodyslam earthquake crunch curse'],
        ['gyarados', 'waterfall crunch icefang dragondance'],
        ['sceptile', 'energyball dragonpulse focusblast swordsdance'],
        ['venusaur', 'energyball sludgebomb earthpower synthesis']
    ]),
    gym('e3', '四天王3', 'ヨミ', '夜道の影', '気づいたときには、うしろ。', '足の速いポケモンで一気に寄せる。守りはうすいので、先に当てる。', 'strong', 'もり', 10, 3, AMBUSH, [
        ['weavile', 'iciclecrash nightslash brickbreak swordsdance'],
        ['garchomp', 'dragonclaw earthquake stoneedge swordsdance'],
        ['jolteon', 'thunderbolt shadowball bugbuzz thunderwave'],
        ['mimikyu', 'playrough shadowclaw zenheadbutt swordsdance'],
        ['sceptile', 'energyball dragonpulse focusblast toxic'],
        ['tyranitar', 'stoneedge crunch earthquake dragondance']
    ]),
    gym('e4', '四天王4', 'テツ', '鋼の門番', '通れるものなら、通れ。', 'はがねと、かたい体の守り。ほのお・かくとう・じめんが突破口。', 'strong', 'みずうみ', 12, 3, STANDARD, [
        ['metagross', 'meteormash zenheadbutt earthquake irondefense'],
        ['scizor', 'xscissor ironhead brickbreak swordsdance'],
        ['lapras', 'surf icebeam thunder toxic'],
        ['tyranitar', 'stoneedge crunch earthquake dragondance'],
        ['snorlax', 'bodyslam earthquake crunch curse'],
        ['golem', 'earthquake stoneedge firepunch irondefense']
    ], 4),
    gym('champion', 'チャンピオン', 'アカツキ', '頂の戦術家', 'ここまでの全部を、見せてごらん。', 'どのタイプにも手がある、隙の少ない6体。相手ごとの弱点を突き分ける。', 'strong', 'みずうみ', 11, 3, STANDARD, [
        ['excadrill', 'earthquake ironhead rockslide swordsdance'],
        ['milotic', 'surf icebeam dragonpulse protect'],
        ['dragonite', 'dragonclaw earthquake thunderpunch dragondance'],
        ['weavile', 'iciclecrash nightslash brickbreak swordsdance'],
        ['golem', 'earthquake stoneedge firepunch irondefense'],
        ['gardevoir', 'psychic moonblast thunderbolt calmmind']
    ])
];

export const gymById = (id) => GYMS.find(g => g.id === id) ?? null;
export const nextGym = (id) => {
    const i = GYMS.findIndex(g => g.id === id);
    return i >= 0 ? GYMS[i + 1] ?? null : null;
};

// 終わった対戦で取れた星（1：勝った、2：残した数、4：ターン）。負けと引き分けは 0
export function starsOf(gymEntry, result, rounds) {
    if (result?.winner !== 0) return 0;
    return 1 | (result.left[0] >= gymEntry.keep ? 2 : 0) | (rounds <= gymEntry.turns ? 4 : 0);
}

export const starCount = (bits) => [1, 2, 4].filter(b => bits & b).length;

export const MAX_STARS = GYMS.length * 3;
export const totalStars = (progress) => GYMS.reduce((sum, g) => sum + starCount(progress[g.id] ?? 0), 0);

// 保存した進み具合 { 番号: 星のビット }。壊れた値は捨てる
export function loadProgress() {
    let saved = null;
    try {
        saved = loadJson(PROGRESS_KEY, null);
    } catch { /* 読めなければ、はじめから */ }
    const progress = {};
    for (const { id } of GYMS) {
        const bits = saved?.[id];
        if (Number.isInteger(bits) && bits > 0 && bits <= 7 && bits & 1) progress[id] = bits;
    }
    return progress;
}

// 星を足して保存する。今回の星を返す
export function recordGym(id, result, rounds) {
    const entry = gymById(id);
    if (!entry) return 0;
    const stars = starsOf(entry, result, rounds);
    if (stars) {
        const progress = loadProgress();
        progress[id] = (progress[id] ?? 0) | stars;
        saveJson(PROGRESS_KEY, progress);
    }
    return stars;
}

// 挑めるか：最初の相手か、1つ前を突破している
export function isOpen(id, progress = loadProgress()) {
    const i = GYMS.findIndex(g => g.id === id);
    return i === 0 || (i > 0 && !!(progress[GYMS[i - 1].id] & 1));
}
