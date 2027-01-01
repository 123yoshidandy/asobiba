/**
 * tools/data/tcgdex-ja/*.json（fetch-cards.mjs で取ったもの）から、public/js/cards/catalog.js を作る
 * 同じ名前・同じ効果のカードは、収録パックが違っても1種類にまとめる。文などは一番新しい版、id は一番古い版の番号
 * prints には、まとめた版の番号を新しい順に入れる
 *
 *   node tools/build-cards.mjs
 */

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeText } from '../public/js/cards/text.js';
import { STANDARD_MARKS } from '../public/js/regulation.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = join(ROOT, 'tools', 'data', 'tcgdex-ja');
const OUT = join(ROOT, 'public', 'js', 'cards', 'catalog.js');

const TYPES = {
    Grass: 'grass', Fire: 'fire', Water: 'water', Lightning: 'lightning', Psychic: 'psychic',
    Fighting: 'fighting', Darkness: 'darkness', Metal: 'metal', Dragon: 'dragon', Colorless: 'colorless'
};
const BASIC_ENERGY_TYPES = { 草: 'grass', 炎: 'fire', 水: 'water', 雷: 'lightning', 超: 'psychic', 闘: 'fighting', 悪: 'darkness', 鋼: 'metal' };
const TRAINER_TYPES = { Item: 'item', Supporter: 'supporter', Stadium: 'stadium', Tool: 'tool' };
const STAGES = { Basic: 0, Stage1: 1, Stage2: 2, VMAX: 1, VSTAR: 1, 'V-UNION': 0 };

// ex 以外の特別なルールのポケモン（V・VMAX・VSTAR・V-UNION・かがやく）。V-UNION だけは、エンジンに入るまで card-data.js の UNIMPLEMENTED_RULES で使えなくしている
// TCGdex は、VSTAR の一部の stage を VMAX と書いているので、名前の終わりで見分ける
function specialRule(card) {
    if (card.stage === 'VSTAR' || /VSTAR$/.test(card.name)) return 'vstar';
    if (card.stage === 'VMAX' || /VMAX$/.test(card.name)) return 'vmax';
    if (card.stage === 'V-UNION' || card.suffix === 'V-UNION' || /V-UNION$/.test(card.name)) return 'vunion';
    // TCGdex は、多くの V に suffix を付けていないので、名前の終わりで見分ける（ポケモンの名前だけに使う）
    if (card.suffix === 'V' || /V$/.test(card.name)) return 'v';
    if (/^かがやく/.test(card.name)) return 'radiant';
    return null;
}

// 前の版で使っていたカードID → 代表の版（ブラウザに保存したデッキを読み替えるため）
const LEGACY = {
    'charmander': ['ヒトカゲ', 'MC-083'],
    'charmeleon': ['リザード', 'MC-084'],
    'mega-charizard-y-ex': ['メガリザードンYex', 'MC-085'],
    'growlithe': ['ガーディ', 'M6-010'],
    'arcanine': ['ウインディ', 'M6-011'],
    'miraidon-ex': ['ミライドンex', 'MC-284'],
    'pikachu': ['ピカチュウ', 'MC-225'],
    'raichu': ['ライチュウ', 'MC-226'],
    'magnemite': ['コイル', 'M1S-027'],
    'magneton': ['レアコイル', 'M1S-028'],
    'magnezone': ['ジバコイル', 'M1S-029'],
    'guy': ['ガイ'],
    'zeiyu': ['ゼイユ', 'MC-715'],
    'lillies-determination': ['リーリエの決心'],
    'mc-hype': ['MCの盛り上げ', 'M6-067'],
    'judge': ['ジャッジマン'],
    'bosss-orders': ['ボスの指令'],
    'ultra-ball': ['ハイパーボール'],
    'buddy-buddy-poffin': ['なかよしポフィン', 'MC-648'],
    'poke-ball': ['モンスターボール', 'MC-669'],
    'rare-candy': ['ふしぎなアメ'],
    'switch': ['ポケモンいれかえ'],
    'potion': ['きずぐすり'],
    'energy-retrieval': ['エネルギー回収', 'M4-104'],
    'energy-search': ['エネルギー転送', 'MC-639'],
    'energy-switch': ['エネルギーつけかえ', 'M5-103'],
    'float-stone': ['ふうせん'],
    'brave-bangle': ['ブレイブバングル', 'M5-107'],
    'lumiose-city': ['ミアレシティ', 'M3-077'],
    'gravity-mountain': ['グラビティーマウンテン', 'M2a-183']
};

// TCGdex のデータに進化元が入っていない進化ポケモンのうち、同じ名前の別の版でも補えないもの（進化の系統から書く）
const KNOWN_EVOLUTIONS = {
    'グレイシア': 'イーブイ', 'ヒスイ ウインディ': 'ヒスイ ガーディ', 'ワタシラガ': 'モンメン', 'カジリガメ': 'カムカメ', 'ランターン': 'チョンチー',
    'ヤドキング': 'ヤドン', 'マホイップ': 'マホミル', 'ガラガラ': 'カラカラ', 'サイドン': 'サイホーン', 'ドサイドン': 'サイドン',
    'マルノーム': 'ゴクリン', 'バイウールー': 'ウールー', 'クエスパトラ': 'マメバッタ', 'フライゴンex': 'ビブラーバ', 'アップリュー': 'カジッチュ',
    'タルップル': 'カジッチュ', 'トランセル': 'キャタピー', 'バタフリー': 'トランセル', 'サナギラス': 'ヨーギラス', 'バンギラス': 'サナギラス',
    'ホップのサダイジャ': 'ホップのスナヘビ', 'マタドガス': 'ドガース', 'Nのギギアル': 'Nのギアル', 'Nのギギギアル': 'Nのギギアル',
    'ヒビキのマグマラシ': 'ヒビキのヒノアラシ', 'ヒビキのバクフーン': 'ヒビキのマグマラシ', 'シロナのミロカロス': 'シロナのヒンバス',
    'カミツオロチ': 'カミッチュ', 'ペパーのヨクバリス': 'ペパーのホシガリス',
    // 化石から進化するもの（化石のグッズは、まだ場に出せない）
    'ズガイドス': '古びたずがいの化石', 'タテトプス': '古びたたての化石', 'リリーラ': '古びたねっこの化石', 'ユレイドル': 'リリーラ',
    // 公式のカード検索のカードのページ（pokemon-card.com/card-search/details.php/card/番号）の「進化」の欄から。右の数は根拠のページの番号
    'キレイハナ': 'クサイハナ', // 42095・43845
    'ガオガエン': 'ニャヒート', // 42109
    'アノプス': 'なぞの化石', // 42141
    'アーマルド': 'アノプス', // 42142
    'ドラミドロ': 'クズモー', // 42153
    'ミノマダム': 'ミノムッチ', // 40912・40955・40968
    'ガーメイル': 'ミノムッチ', // 40913
    'エンペルト': 'ポッタイシ', // 40929
    'ガバイト': 'フカマル', // 40976・44100
    'ガブリアス': 'ガバイト', // 40977
    'ムクバード': 'ムックル', // 40981・42610
    'ムクホーク': 'ムクバード', // 40982・42611
    'ナマズン': 'ドジョッチ', // 41208・43175
    'アヤシシ': 'オドシシ', // 41222
    'バサギリ': 'ストライク', // 41232
    'ヒスイ ハリーマン': 'ヒスイ ハリーセン', // 41234
    'ルガルガンex': 'イワンコ', // 43015
    'ゴーゴート': 'メェークル', // 42550
    'ギャラドスex': 'コイキング', // 42560
    'ドクロッグex': 'グレッグル', // 42601
    'パフュートンex': 'グルトン', // 42614
    'カブト': '古びたこうらの化石', // 43461
    'プテラ': '古びたひみつのコハク', // 43463
    'オムナイト': '古びたかいの化石', // 43459
    'ハラバリーex': 'ズピカ', // 43161
    'デカヌチャンex': 'ナカヌチャン', // 43171
    'ヤドキングex': 'ヤドン', // 43237
    'ポットデス': 'ヤバチャ', // 43243
    'コノヨザルex': 'オコリザル', // 43247
    'ダイオウドウex': 'ゾウドウ', // 43261
    'パルデア ドオー': 'パルデア ウパー', // 43911
    'バンギラスex': 'サナギラス', // 43874
    'ビークインex': 'ミツハニー', // 43893
    'ユキメノコex': 'ユキワラシ', // 44073
    'ガブリアスex': 'ガバイト', // 46700
    'サーフゴーex': 'コレクレー', // 46778
    'バクオング': 'ドゴーム', // 44303
    'ドゴーム': 'ゴニョニョ', // 44302
    'アマージョex': 'アママイコ', // 44266
    'デスカーンex': 'デスマス', // 44277
    'グソクムシャex': 'コソクムシ', // 44268
    'ギルガルドex': 'ニダンギル', // 44357
    'イッカネズミex': 'ワッカネズミ', // 44369
    'チルタリスex': 'チルット', // 44358
};

// 文の中のエネルギーの記号（[R] など）の数。版によって記号が抜けていることがあるので、多い版の文を使う
const symbolCount = card => (JSON.stringify(card).match(/\[[A-Z]\]/g) ?? []).length;

// TCGdex にない収録商品のカードは、公式のカード検索から書き写したもの（tools/data/official-cards.json）を足す
const sets = [
    ...readdirSync(DATA_DIR).filter(name => name.endsWith('.json')).map(name => JSON.parse(readFileSync(join(DATA_DIR, name), 'utf8'))),
    ...JSON.parse(readFileSync(join(ROOT, 'tools', 'data', 'official-cards.json'), 'utf8')).sets
];
const releaseOf = new Map(sets.map(set => [set.id, set.releaseDate ?? '']));
const prints = sets.flatMap(set => set.cards);

const cost = list => (list ?? []).filter(type => type !== 'Void').map(type => TYPES[type] ?? 'unknown');

// ダメージの「30+」「20×」などをそろえる（数値と、表に出す書き方）
function parseDamage(value) {
    if (value === undefined || value === null || value === '') return { damage: 0, damageText: '' };
    const text = normalizeText(String(value)).replace(/x$/i, '×');
    const number = Number.parseInt(text, 10);
    return { damage: Number.isNaN(number) ? 0 : number, damageText: text };
}

// TCGdex の一部のワザは、ダメージの欄が空で、ワザ名のあとにダメージが付く（「ビッグバンアーム 250-」）。名前とダメージに分ける
function fixDamageInName(attack) {
    const m = attack.name.match(/^(.+?)\s+(\d+)([-+×])$/);
    if (!m || attack.damageText) return attack;
    return { ...attack, name: m[1], damage: Number(m[2]), damageText: `${m[2]}${m[3]}` };
}

// TCGdex の一部の VSTAR は、VSTARパワーの特性が「名前が『特性』の空のワザ」と、そのあとの「特性の名前と文を持つワザ」の2つに分かれ、
// 特性の欄は文のない空の1件になっている。1つの特性にまとめ直す
function fixPseudoAbility(result) {
    const index = result.attacks.findIndex((attack, i) => attack.name === '特性' && !attack.text && result.attacks[i + 1]);
    if (index < 0 || (result.abilities ?? []).some(ability => ability.name || ability.text)) return;
    const [, real] = result.attacks.splice(index, 2);
    result.abilities = [{ name: real.name, text: real.text }];
}

function convert(card) {
    const regulation = card.regulationMark ?? null;
    if (card.category === 'Energy') {
        if (card.energyType === 'Normal') {
            const type = BASIC_ENERGY_TYPES[card.name.replace(/^基本|エネルギー$/g, '')];
            return { id: `basic-${type}-energy`, kind: 'energy', basic: true, energyType: type, name: card.name, regulation: null };
        }
        return { id: card.id, kind: 'energy', basic: false, name: card.name, text: card.effect ?? '', regulation };
    }
    if (card.category === 'Trainer') {
        const result = { id: card.id, kind: 'trainer', trainerType: TRAINER_TYPES[card.trainerType] ?? 'unknown', name: card.name, text: card.effect ?? '', regulation };
        if (card.rarity === 'ACE SPEC Rare') result.aceSpec = true;
        return result;
    }
    const stage = card.stage === 'MEGA' ? (card.evolveFrom ? 1 : 0) : (STAGES[card.stage] ?? -1);
    const result = {
        id: card.id,
        kind: 'pokemon',
        name: card.name,
        stage,
        evolvesFrom: card.evolveFrom ?? null,
        hp: card.hp,
        type: TYPES[card.types?.[0]] ?? 'colorless',
        weakness: card.weaknesses?.[0] ? TYPES[card.weaknesses[0].type] : null,
        resistance: card.resistances?.[0] ? TYPES[card.resistances[0].type] : null,
        retreat: card.retreat ?? 0,
        rule: card.suffix === 'EX' || /ex$/.test(card.name) ? (card.name.startsWith('メガ') ? 'mega' : 'ex') : specialRule(card),
        regulation
    };
    // VMAX・VSTAR は、同じ名前の V から進化する（TCGdex の進化元は、抜けていたり nullV と書かれていたりする）
    if (result.rule === 'vmax' || result.rule === 'vstar') result.evolvesFrom = card.name.replace(/(VMAX|VSTAR)$/, 'V');
    if (card.abilities?.length) result.abilities = card.abilities.map(ability => ({ name: ability.name, text: ability.effect ?? '' }));
    result.attacks = (card.attacks ?? []).map(attack => fixDamageInName({ name: attack.name, cost: cost(attack.cost), ...parseDamage(attack.damage), text: attack.effect ?? '' }));
    fixPseudoAbility(result);
    return result;
}

// 名前と効果が同じなら同じカード（id・マーク・どの版かは比べない。版によって抜けていることがある、エネルギーの記号と進化元も比べない）
function signature(card) {
    const { id, regulation, evolvesFrom, ...rest } = card;
    return JSON.stringify(rest, (key, value) => (typeof value === 'string' ? normalizeText(value).replace(/\[[A-Z]\]/g, '') : value));
}

// トレーナーズの文の終わりにつく、ルールの注意書き（効果ではないので消す）
const TRAINER_REMINDERS = [
    /\s*サポートは、自分の番に1枚しか使えない。$/,
    /\s*スタジアムは、自分の番に1枚、バトル場の横に出せる。別のスタジアムが場に出たなら、このカードをトラッシュする。同じ名前のスタジアムは場に出せない。$/,
    /\s*ポケモンのどうぐは、自分の番に何枚でも、自分のポケモンにつけられる。ポケモン1匹につき1枚だけつけられ、つけたままにする。$/,
    /\s*グッズは、自分の番に何枚でも使える。$/
];
const stripReminders = text => TRAINER_REMINDERS.reduce((result, re) => result.replace(re, ''), text);

// トレーナーズと特殊エネルギーは、名前が同じなら同じカード（版によって言い回しや注意書きが少し違うだけ）
// ポケモンは、名前が同じでもワザや HP が違えば別のカード
// 記号が抜けている文を、Limitless TCG のページの文で直す（tools/data/text-fixes.json）
const TEXT_FIXES = JSON.parse(readFileSync(join(ROOT, 'tools', 'data', 'text-fixes.json'), 'utf8')).fixes;
function applyTextFixes(card) {
    const fixes = TEXT_FIXES[card.name];
    if (!fixes) return;
    if (fixes.text !== undefined && card.text !== undefined) card.text = fixes.text;
    (card.abilities ?? []).forEach(ability => { if (fixes[`ability:${ability.name}`]) ability.text = fixes[`ability:${ability.name}`]; });
    (card.attacks ?? []).forEach(attack => { if (fixes[`attack:${attack.name}`]) attack.text = fixes[`attack:${attack.name}`]; });
}

// TCGdex の進化元の誤りを直す（版の番号 → 正しい進化元。Limitless TCG のページと進化の系統で確かめたもの）
const EVOLUTION_FIXES = {
    'M1L-005': 'タマタマ', 'M1L-066': 'タマタマ', // アローラナッシー と書かれている
    'M1L-009': 'コノハナ', // ダーテングGX
    'M2-003': 'クサイハナ', // ラフレシアGX
    'M2-013': 'リザード', 'M2-094': 'リザード', 'M2-110': 'リザード', 'M2-116': 'リザード', // メガリザードンYex
    'M2-020': 'カルボウ', // グレンアルマex
    'M2-038': 'モンメン', // エルフーンex
    'M3-049': 'ゴースト', // メガゲンガーex
    'S10D-035': '古びたずがいの化石', // ズガイドス（なぞの化石 と書かれている。ほかの版と同じにする）
    'S6H-045': 'ガラル ヤドン' // ガラル ヤドキング（ガラル ヤドラン と書かれている）
};
// 空白や全角・半角の違いだけなら、実在するポケモンの名前に合わせる（アローライシツブテ → アローラ イシツブテ）
const looseName = name => name.normalize('NFKC').replace(/\s+/g, '');
const POKEMON_NAMES = new Map(prints.filter(print => print.category === 'Pokemon').map(print => [looseName(print.name), print.name]));
function fixEvolution(card) {
    if (card.kind !== 'pokemon' || !card.evolvesFrom) return;
    if (EVOLUTION_FIXES[card.id]) card.evolvesFrom = EVOLUTION_FIXES[card.id];
    else if (!/化石/.test(card.evolvesFrom)) card.evolvesFrom = POKEMON_NAMES.get(looseName(card.evolvesFrom)) ?? card.evolvesFrom;
}

// TCGdex のワザの誤りを直す（版の番号 → ワザの番号と正しい中身）
const ATTACK_FIXES = {
    'SV-P-155': { 0: { name: 'リターンチャージ', damage: 0, damageText: '', text: 'このポケモンをベンチポケモンと入れ替える。その後、自分の手札から「基本[L]エネルギー」を2枚まで選び、このポケモンにつける。' } }
};
function fixAttacks(card) {
    for (const [index, fix] of Object.entries(ATTACK_FIXES[card.id] ?? {})) Object.assign(card.attacks[index], fix);
}

const groups = new Map();
for (const print of prints) {
    const card = convert(print);
    applyTextFixes(card);
    fixEvolution(card);
    fixAttacks(card);
    if (card.text !== undefined) card.text = stripReminders(card.text);
    const key = card.kind === 'pokemon' ? signature(card) : card.kind === 'energy' && card.basic ? card.id : `${card.kind}:${card.name}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ card, print });
}

const newer = (a, b) => (releaseOf.get(b.print.set.id) ?? '').localeCompare(releaseOf.get(a.print.set.id) ?? '') || a.print.id.localeCompare(b.print.id);
// 中身は、エネルギーの記号が一番多い版（同じなら一番新しい版）のもの。id は一番古い版の番号（新しいパックで再録されても、id が変わらないように）
const catalog = [...groups.values()].map(entries => {
    entries.sort(newer);
    const best = entries.reduce((chosen, entry) => (symbolCount(entry.card) > symbolCount(chosen.card) ? entry : chosen), entries[0]);
    const card = { ...best.card };
    if (card.kind === 'pokemon' && !card.evolvesFrom) card.evolvesFrom = entries.find(entry => entry.card.evolvesFrom)?.card.evolvesFrom ?? null;
    // （エクストラの古い版が加わっても id が変わらないように、スタンダードのマークの版があれば、そのうち一番古い版）
    if (!(card.kind === 'energy' && card.basic)) {
        const standard = entries.filter(entry => STANDARD_MARKS.includes(entry.card.regulation));
        card.id = (standard.length ? standard : entries)[(standard.length ? standard : entries).length - 1].print.id;
    }
    const marks = entries.map(entry => entry.card.regulation).filter(Boolean).sort();
    if (card.regulation !== null) card.regulation = marks[marks.length - 1] ?? null;
    if (!(card.kind === 'energy' && card.basic)) card.prints = entries.map(entry => entry.print.id);
    if (entries.some(entry => entry.card.aceSpec)) card.aceSpec = true;
    return card;
});

// TCGdex の一部の版（M6a-164 のアルセウスVSTAR など）は、VSTARパワーの特性が抜けている。
// VSTARパワーのある同じ名前のカードがあれば、その版にまとめる（抜けている版の番号は prints に残す）
const hasVstarPower = card => [...(card.abilities ?? []), ...card.attacks].some(item => /VSTARパワーを1回しか使えない/.test(normalizeText(item.text ?? '')));
const withVstarPower = new Map(catalog.filter(card => card.rule === 'vstar' && hasVstarPower(card)).map(card => [card.name, card]));
for (let i = catalog.length - 1; i >= 0; i--) {
    const card = catalog[i];
    const full = withVstarPower.get(card.name);
    if (card.rule !== 'vstar' || hasVstarPower(card) || !full) continue;
    full.prints = [...full.prints, ...card.prints];
    catalog.splice(i, 1);
}

// 進化元が入っていない進化ポケモンは、同じ名前の別のカード（ワザなどが違う版）か、進化の系統から補う
const fromByName = new Map(catalog.filter(card => card.kind === 'pokemon' && card.evolvesFrom).map(card => [card.name, card.evolvesFrom]));
const missingFrom = [];
catalog.filter(card => card.kind === 'pokemon' && card.stage > 0 && !card.evolvesFrom).forEach(card => {
    card.evolvesFrom = fromByName.get(card.name) ?? KNOWN_EVOLUTIONS[card.name] ?? null;
    if (!card.evolvesFrom) missingFrom.push(`${card.name}（${card.id}）`);
});
if (missingFrom.length) console.log(`進化元がわからない進化ポケモン：${missingFrom.join('・')}`);

// 進化元の確かめ：その名前のポケモンがいて、進化の段階がちょうど1つ下か（新しいパックで TCGdex の誤りが入っても気づけるように）
const stagesOf = new Map();
for (const card of catalog.filter(item => item.kind === 'pokemon')) stagesOf.set(card.name, new Set([...(stagesOf.get(card.name) ?? []), card.stage]));
const allNames = new Set(prints.filter(print => print.category === 'Pokemon').map(print => print.name));
const badFrom = catalog.filter(card => card.kind === 'pokemon' && card.evolvesFrom && !/化石/.test(card.evolvesFrom)).flatMap(card => {
    if (!allNames.has(card.evolvesFrom)) return [`${card.name}（${card.id}）← ${card.evolvesFrom}：その名前のポケモンがいない`];
    const stages = stagesOf.get(card.evolvesFrom);
    if (stages && !stages.has(card.stage - 1)) return [`${card.name}（${card.id}）← ${card.evolvesFrom}：進化の段階が合わない`];
    return [];
});
if (badFrom.length) console.log(`進化元を確かめたいポケモン：\n  ${badFrom.join('\n  ')}`);

const KIND_ORDER = { pokemon: 0, trainer: 1, energy: 2 };
catalog.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.id.localeCompare(b.id));

// TCGdex にない印（テラスタル・古代・未来・ACE SPEC）を、Limitless TCG の検索結果から補う
const tags = JSON.parse(readFileSync(join(ROOT, 'tools', 'data', 'limitless-tags.json'), 'utf8'));
const toPrintId = text => {
    const [set, number] = text.split(' ');
    return `${set === 'SVP' ? 'SV-P' : set}-${number.padStart(3, '0')}`;
};
const tagged = name => new Set(tags[name].map(toPrintId));
const [teraPrints, ancientPrints, futurePrints] = ['tera', 'ancient', 'future'].map(tagged);
const aceSpecNames = new Set(tags.aceSpecNames);
const tagCounts = { tera: 0, ancient: 0, future: 0, aceSpec: 0 };
catalog.forEach(card => {
    const prints = card.prints ?? [];
    if (card.kind === 'pokemon' && prints.some(print => teraPrints.has(print))) { card.tera = true; tagCounts.tera++; }
    if (prints.some(print => ancientPrints.has(print))) { card.ancient = true; tagCounts.ancient++; }
    if (prints.some(print => futurePrints.has(print))) { card.future = true; tagCounts.future++; }
    if (card.kind !== 'pokemon' && aceSpecNames.has(card.name)) card.aceSpec = true;
    if (card.aceSpec) tagCounts.aceSpec++;
});
console.log(`印：テラスタル ${tagCounts.tera}・古代 ${tagCounts.ancient}・未来 ${tagCounts.future}・ACE SPEC ${tagCounts.aceSpec}`);

const legacyIds = {};
for (const [oldId, [name, printId]] of Object.entries(LEGACY)) {
    const found = (printId && catalog.find(card => card.prints?.includes(printId))) || catalog.find(card => card.name === name);
    if (!found) throw new Error(`前の版のカード ${oldId}（${name}）が見つかりません`);
    legacyIds[oldId] = found.id;
}

const lines = [
    '// tools/build-cards.mjs が tools/data/tcgdex-ja から作るファイル。手で直さない',
    '// データ：TCGdex（https://tcgdex.dev）',
    '',
    'export const CATALOG = [',
    ...catalog.map(card => `${JSON.stringify(card)},`),
    '];',
    '',
    `export const LEGACY_IDS = ${JSON.stringify(legacyIds, null, 4)};`,
    ''
];
writeFileSync(OUT, lines.join('\n'));
const count = kind => catalog.filter(card => card.kind === kind).length;
console.log(`${prints.length} 枚から ${catalog.length} 種類（ポケモン ${count('pokemon')}・トレーナーズ ${count('trainer')}・エネルギー ${count('energy')}）を書き出しました`);
