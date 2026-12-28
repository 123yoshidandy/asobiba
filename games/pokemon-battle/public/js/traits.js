/**
 * 版3：特性（1匹に1つ、決まっている）と持ち物（編成で選ぶ）、それを入れたダメージ・命中の計算
 * 版1・版2の局面は、今までの計算（damage.js）をそのまま返す
 */

import { MOVES, effectiveness } from './data.js';
import { calcDamage, accuracy } from './damage.js';

export const ABILITIES = {
    quickattack: { name: 'でんこうせっか', text: '移動力が1多く、与えるダメージは1.4倍、受けるダメージは0.7倍' },
    chlorophyll: { name: 'ようりょくそ', text: '草むらにいると、与えるダメージが1.3倍' },
    sniper: { name: 'ねらいうち', text: '高台にいると、与えるダメージが1.3倍' },
    swiftswim: { name: 'すいすい', text: '水にいると、与えるダメージが1.3倍' },
    levitate: { name: 'ふゆう', text: 'じめんの技を受けない' },
    thickfat: { name: 'あついしぼう', text: 'ほのお・こおりの技のダメージが半分' },
    multiscale: { name: 'マルチスケイル', text: 'HPが満タンのとき、受けるダメージが半分' },
    intimidate: { name: 'いかく', text: '隣にいる敵の物理技のダメージを25%下げる' },
    waterabsorb: { name: 'ちょすい', text: 'みずの技を受けず、HPが1/4回復' },
    voltabsorb: { name: 'ちくでん', text: 'でんきの攻撃技を受けず、HPが1/4回復' },
    magicguard: { name: 'マジックガード', text: '技を直接受けたとき以外は、HPが減らない' },
    guts: { name: 'こんじょう', text: '状態異常のとき、物理技のダメージが1.5倍（やけどでも下がらない）' },
    sturdy: { name: 'がんじょう', text: 'HPが満タンなら、1回の技ではたおれない' },
    technician: { name: 'テクニシャン', text: '威力80以下の技のダメージが1.3倍' },
    moxie: { name: 'じしんかじょう', text: '相手をたおすと、こうげきととくこうが上がる' },
    roughskin: { name: 'さめはだ', text: '隣から物理技を当ててきた相手のHPを1/12減らす' },
    synchronize: { name: 'シンクロ', text: '状態異常にされると、相手も同じ状態異常にする' },
    toughclaws: { name: 'かたいツメ', text: '隣の相手への技のダメージが1.2倍' },
    friendguard: { name: 'フレンドガード', text: '隣の味方が受けるダメージを25%下げる' },
    pursuit: { name: 'おいうち', text: '隣に仲間がいない相手へのダメージが1.25倍' },
    leafhide: { name: 'くさがくれ', text: '草むらにいると、相手の技がさらに当たりにくい' },
    disguise: { name: 'ばけのかわ', text: '最初に受ける攻撃のダメージを1回だけ防ぐ' },
    solidrock: { name: 'ハードロック', text: 'こうかばつぐんの技のダメージを20%下げる' },
    keeneye: { name: 'するどいめ', text: '草むらの相手にも、命中が下がらない' },
    protean: { name: 'へんげんじざい', text: 'どの技も、タイプ一致（1.5倍）になる' },
    speedy: { name: 'かそく', text: '移動力が1多い' },
    serenegrace: { name: 'てんのめぐみ', text: '技の追加効果が起きる確率が2倍' },
    moldbreaker: { name: 'かたやぶり', text: '相手の特性（いかく・がんじょうなど、身を守るもの）を無視して攻撃する。当てた後に起きる特性（さめはだ・シンクロ）は起きる' }
};

export const ABILITY_OF = {
    venusaur: 'chlorophyll', charizard: 'sniper', blastoise: 'swiftswim', pikachu: 'quickattack', gengar: 'levitate',
    snorlax: 'thickfat', dragonite: 'multiscale', gyarados: 'intimidate', lapras: 'waterabsorb', alakazam: 'magicguard',
    machamp: 'guts', golem: 'sturdy', arcanine: 'intimidate', jolteon: 'voltabsorb', scizor: 'technician',
    tyranitar: 'moxie', lucario: 'keeneye', garchomp: 'roughskin', gardevoir: 'synchronize', metagross: 'toughclaws',
    sylveon: 'friendguard', weavile: 'pursuit', sceptile: 'leafhide', mimikyu: 'disguise',
    blissey: 'friendguard', skarmory: 'sturdy', rhyperior: 'solidrock', milotic: 'synchronize', breloom: 'technician',
    crobat: 'multiscale', greninja: 'protean', blaziken: 'speedy', togekiss: 'serenegrace', excadrill: 'moldbreaker',
    magnezone: 'sniper', mamoswine: 'thickfat'
};

export const ITEMS = {
    leftovers: { name: 'たべのこし', text: '自分のフェイズの終わりに、HPが1/16回復' },
    sitrus: { name: 'オボンのみ', text: 'HPが半分以下になると、1回だけ1/4回復' },
    lum: { name: 'ラムのみ', text: '状態異常になると、1回だけすぐ治る' },
    sash: { name: 'きあいのタスキ', text: 'HPが満タンなら、1回だけ1残ってたえる' },
    lifeorb: { name: 'いのちのたま', text: 'ダメージ1.3倍。当てるたび自分のHPが1/10減る' },
    expertbelt: { name: 'たつじんのおび', text: 'こうかばつぐんのダメージが1.25倍' },
    scarf: { name: 'こだわりスカーフ', text: '移動力が1多い' },
    widelens: { name: 'こうかくレンズ', text: '技の命中が1.1倍' },
    helmet: { name: 'ゴツゴツメット', text: '隣から物理技を当ててきた相手のHPを1/6減らす' },
    vest: { name: 'とつげきチョッキ', text: '受ける特殊技のダメージを25%下げる' }
};

// はじめの編成と、CPU の手持ちのおすすめ（先頭から、まだ使っていないものを持つ）
export const ITEM_PICKS = {
    venusaur: ['sitrus', 'leftovers'], charizard: ['lifeorb', 'widelens'], blastoise: ['leftovers', 'vest'], pikachu: ['sash', 'lifeorb'],
    gengar: ['expertbelt', 'sash'], snorlax: ['lum', 'leftovers'], dragonite: ['lum', 'lifeorb'], gyarados: ['sitrus', 'lum'],
    lapras: ['vest', 'leftovers'], alakazam: ['lifeorb', 'sash'], machamp: ['lum', 'vest'], golem: ['helmet', 'leftovers'],
    arcanine: ['expertbelt', 'sitrus'], jolteon: ['scarf', 'lifeorb'], scizor: ['lum', 'lifeorb'], tyranitar: ['vest', 'scarf'],
    lucario: ['lifeorb', 'expertbelt'], garchomp: ['widelens', 'lum'], gardevoir: ['leftovers', 'widelens'], metagross: ['lum', 'vest'],
    sylveon: ['leftovers', 'sitrus'], weavile: ['scarf', 'sash'], sceptile: ['widelens', 'lifeorb'], mimikyu: ['lum', 'lifeorb'],
    blissey: ['vest', 'leftovers'], skarmory: ['helmet', 'leftovers'], rhyperior: ['scarf', 'sitrus'], milotic: ['leftovers', 'lum'],
    breloom: ['sash', 'scarf'], crobat: ['sitrus', 'widelens'], greninja: ['sash', 'expertbelt'], blaziken: ['lifeorb', 'expertbelt'],
    togekiss: ['scarf', 'leftovers'], excadrill: ['sash', 'scarf'], magnezone: ['vest', 'widelens'], mamoswine: ['sitrus', 'scarf']
};

// ids の順に、持ち物が重ならないように選ぶ
export function pickItems(ids) {
    const used = new Set();
    return ids.map(id => {
        const item = [...ITEM_PICKS[id], ...Object.keys(ITEMS)].find(x => !used.has(x));
        used.add(item);
        return item;
    });
}

// CPU がよく呼ぶので、配列やクロージャを作らない
function onTerrain(s, kind, c) {
    const list = s.map[kind];
    if (list) for (let i = 0; i < list.length; i++) if (list[i][0] === c.x && list[i][1] === c.y) return true;
    return false;
}
const beside = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;
const NO_TAGS = Object.freeze([]);
const ABSORB = { levitate: 'ground', waterabsorb: 'water', voltabsorb: 'electric' };

/**
 * 局面 s の席 seat の u が、マス at から t に moveId を当てたときのダメージ
 * { damage, eff, tags（効いた特性・持ち物の名前）, absorb?, veil?, endure?（'ability'|'item'） }
 */
export function strike(s, seat, u, t, moveId, roll, at = u) {
    const ver = s.ver ?? 1;
    const base = calcDamage(u, t, moveId, roll, ver);
    if (ver < 3) return { ...base, tags: [] };
    const move = MOVES[moveId];
    if (move.cat === 'st') return { ...base, tags: [] };
    const def = u.ability === 'moldbreaker' ? null : t.ability;
    if (ABSORB[def] === move.type) return { damage: 0, eff: 0, tags: [ABILITIES[def].name], absorb: def !== 'levitate' };
    if (base.eff === 0) return { ...base, tags: [] };
    if (def === 'disguise' && t.veil) return { damage: 0, eff: base.eff, tags: [ABILITIES.disguise.name], veil: true };

    const physical = move.cat === 'p';
    const mine = u.ability;
    const stab = u.types.includes(move.type);
    let rate = 1;
    let tags = NO_TAGS;
    const by = (n, name) => {
        rate *= n;
        if (tags === NO_TAGS) tags = [];
        tags.push(name);
    };

    // まわりのポケモン：仲間がそばにいるか・フレンドガード・いかく
    let lonely = true;
    let guarded = false;
    let cowed = physical && t.ability === 'intimidate' && beside(t, at);
    const friends = s.sides[1 - seat].units;
    for (let i = 0; i < friends.length; i++) {
        const f = friends[i];
        if (f.fainted || f.id === t.id) continue;
        const near = beside(f, t);
        if (near) lonely = false;
        if (near && f.ability === 'friendguard') guarded = true;
        if (physical && f.ability === 'intimidate' && beside(f, at)) cowed = true;
    }

    if (mine === 'technician' && move.power <= 80) by(1.3, ABILITIES.technician.name);
    else if (mine === 'quickattack') by(1.4, ABILITIES.quickattack.name);
    else if (mine === 'protean' && !stab) by(1.5, ABILITIES.protean.name);
    else if (mine === 'guts' && physical && u.status) by(u.status === 'brn' ? 3 : 1.5, ABILITIES.guts.name);
    else if (mine === 'toughclaws' && beside(at, t)) by(1.2, ABILITIES.toughclaws.name);
    else if (mine === 'swiftswim' && onTerrain(s, 'water', at)) by(1.3, ABILITIES.swiftswim.name);
    else if (mine === 'chlorophyll' && onTerrain(s, 'grass', at)) by(1.3, ABILITIES.chlorophyll.name);
    else if (mine === 'sniper' && onTerrain(s, 'high', at)) by(1.3, ABILITIES.sniper.name);
    else if (mine === 'pursuit' && lonely) by(1.25, ABILITIES.pursuit.name);
    // 版4：かたやぶりは、相手のいかくも受けない
    if (cowed && !(ver >= 4 && mine === 'moldbreaker')) by(0.75, ABILITIES.intimidate.name);
    if (guarded && mine !== 'moldbreaker') by(0.75, ABILITIES.friendguard.name);
    if (def === 'quickattack') by(0.7, ABILITIES.quickattack.name);
    else if (def === 'multiscale' && t.hp === t.maxHp) by(0.5, ABILITIES.multiscale.name);
    else if (def === 'thickfat' && (move.type === 'fire' || move.type === 'ice')) by(0.5, ABILITIES.thickfat.name);
    else if (def === 'solidrock' && base.eff > 1) by(0.8, ABILITIES.solidrock.name);
    if (u.item === 'lifeorb') by(1.3, ITEMS.lifeorb.name);
    else if (u.item === 'expertbelt' && base.eff > 1) by(1.25, ITEMS.expertbelt.name);
    if (t.item === 'vest' && !physical) by(0.75, ITEMS.vest.name);

    let damage = Math.max(1, Math.floor(base.damage * rate));
    let endure = null;
    if (damage >= t.hp && t.hp === t.maxHp && t.hp > 1) {
        if (def === 'sturdy') endure = 'ability';
        else if (t.item === 'sash' && !t.itemUsed) endure = 'item';
        if (endure) {
            damage = t.hp - 1;
            if (tags === NO_TAGS) tags = [];
            tags.push(endure === 'ability' ? ABILITIES.sturdy.name : ITEMS.sash.name);
        }
    }
    return { damage, eff: base.eff, tags, endure };
}

// 追加効果が起きる確率（%）。u は技を使うポケモン（決まっていなければ省く。特性のない版は、もとのまま）
export const effectChance = (u, chance) => Math.min(100, chance * (u?.ability === 'serenegrace' ? 2 : 1));

// 命中率（%）。t がいるマスの地形と、特性・持ち物を入れる
export function accuracyOf(s, u, t, moveId) {
    const ver = s.ver ?? 1;
    const grass = onTerrain(s, 'grass', t);
    if (ver < 3) return accuracy(moveId, ver, grass);
    const plain = accuracy(moveId, ver, grass && u.ability !== 'keeneye');
    const hidden = grass && t.ability === 'leafhide' && u.ability !== 'keeneye' && u.ability !== 'moldbreaker';
    const sure = accuracy(moveId, ver, true) === 100;
    return sure ? 100 : Math.min(100, plain * (hidden ? 0.75 : 1) * (u.item === 'widelens' ? 1.1 : 1));
}
