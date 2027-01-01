/**
 * カードの定義
 * スタンダード・エクストラ（regulation.js。マーク E〜J）の実在カードを、名前と効果で1種類として持つ
 * データは cards/catalog.js（tools/build-cards.mjs が TCGdex のデータから作る）。id は一番古い版の番号（ほかの版の番号は prints に持ち、resolveCardId で読み替える）
 *
 * ポケモン：{ kind: 'pokemon', stage(0=たね,1,2), evolvesFrom(進化元の名前), hp, type, weakness, resistance, retreat,
 *            rule('ex'・'v'・'vstar' ならきぜつでサイド2枚、'mega'・'vmax' は3枚、'radiant'（かがやく）は1枚でデッキに1枚まで。'vunion'（V-UNION）は3枚で、トラッシュの4枚を組み合わせてベンチに出す), tera(ベンチでワザのダメージを受けない), ability, attacks }
 *   ワザ：{ name, cost: [タイプ...], damage, damageText, text, before(ctx), after(ctx), expected(ctx) }
 *     before はダメージの前（ダメージの増減）、after はダメージの後（特殊状態・入れ替えなど）に呼ぶ
 *     expected は CPU がダメージを見積もるときに使う（乱数を使わない。コインはオモテ・ウラの平均で見る）
 *     効果は、文を読み替えて作る（cards/attack-effects.js）。読み替えられないものは cards/attack-overrides.js に書く
 *     vstarPower：VSTARパワーのワザ（対戦中、プレイヤーごとに、ワザと特性を合わせて1回だけ。player.vstarUsed に印を持つ）
 *   特性：{ name, text, type, canUse, use, vstarPower }（cards/ability-effects.js）
 * トレーナーズ：{ kind: 'trainer', trainerType: 'item' | 'supporter' | 'stadium' | 'tool', text, canPlay, play }（cards/trainer-effects.js）
 * エネルギー：{ kind: 'energy', basic, energyType }
 *
 * supported：効果がすべて動くか。動かないカードはデッキに入れられない
 */

import { CATALOG, LEGACY_IDS } from './cards/catalog.js';
import { EXTRA_MARKS } from './regulation.js';
import { compileAttackText } from './cards/attack-effects.js';
import { EXTRA_RULES, extraWholeText } from './cards/attack-extra.js';
import { ATTACK_OVERRIDES as OVERRIDES_BASE } from './cards/attack-overrides.js';
import { ATTACK_OVERRIDES as OVERRIDES_A } from './cards/attack-overrides-a.js';
import { ATTACK_OVERRIDES as OVERRIDES_B } from './cards/attack-overrides-b.js';
import { TEXT_ATTACKS } from './cards/attack-overrides-c.js';
import { ATTACK_OVERRIDES as OVERRIDES_V } from './cards/attack-overrides-v.js';
import { ABILITY_EFFECTS as ABILITIES_BASE } from './cards/ability-effects.js';
import { ABILITY_EFFECTS as ABILITIES_A } from './cards/abilities/abilities-a.js';
import { ABILITY_EFFECTS as ABILITIES_B } from './cards/abilities/abilities-b.js';
import { ABILITY_EFFECTS as ABILITIES_C } from './cards/abilities/abilities-c.js';
import { ABILITY_EFFECTS as ABILITIES_TAGS } from './cards/abilities/abilities-tags.js';
import { ABILITY_EFFECTS as ABILITIES_MORE } from './cards/abilities/abilities-more.js';
import { ABILITY_EFFECTS as ABILITIES_V } from './cards/abilities/abilities-v.js';
import { ABILITY_EFFECTS as ABILITIES_LAST } from './cards/abilities/abilities-last.js';
import { extraAbility } from './cards/abilities/abilities-extra.js';
import { TEXT_ABILITIES } from './cards/abilities/abilities-text.js';
import { TRAINER_EFFECTS as TRAINERS_BASE } from './cards/trainer-effects.js';
import { TRAINER_EFFECTS as SUPPORTERS } from './cards/trainers/supporters.js';
import { TRAINER_EFFECTS as ITEMS } from './cards/trainers/items.js';
import { TRAINER_EFFECTS as TOOLS } from './cards/trainers/tools.js';
import { TRAINER_EFFECTS as STADIUMS } from './cards/trainers/stadiums.js';
import { TRAINER_EFFECTS as EXTRAS } from './cards/trainers/extras.js';
import { TRAINER_EFFECTS as FOSSILS } from './cards/trainers/fossils.js';
import { TRAINER_EFFECTS as EFG_ITEMS } from './cards/trainers/efg-items.js';
import { TRAINER_EFFECTS as EFG_TOOLS } from './cards/trainers/efg-tools.js';
import { TRAINER_EFFECTS as EFG_STADIUMS } from './cards/trainers/efg-stadiums.js';
import { TRAINER_EFFECTS as EFG_SUPPORTERS } from './cards/trainers/efg-supporters.js';
import { TRAINER_EFFECTS as EFG_STRIKE } from './cards/trainers/efg-strike.js';
import { TRAINER_EFFECTS as EFG_LOST } from './cards/trainers/efg-lost.js';
import { ENERGY_EFFECTS as ENERGIES_BASE } from './cards/energy-effects.js';
import { ENERGY_EFFECTS as ENERGIES_EFG } from './cards/energy-efg.js';
import { STRIKE_PRINTS } from './cards/strike-tags.js';

// 読み替えられないワザは「カードのID/ワザ名」か「カード名/ワザ名」で引く
const ATTACK_OVERRIDES = { ...OVERRIDES_BASE, ...OVERRIDES_A, ...OVERRIDES_B, ...OVERRIDES_V };

// 効果は、種類ごとのファイルに分けて書く（同じ名前があれば、後のファイルのものを使う）
const ENERGY_EFFECTS = { ...ENERGIES_BASE, ...ENERGIES_EFG };
const TRAINER_EFFECTS = { ...TRAINERS_BASE, ...SUPPORTERS, ...ITEMS, ...TOOLS, ...STADIUMS, ...EXTRAS, ...FOSSILS, ...EFG_ITEMS, ...EFG_TOOLS, ...EFG_STADIUMS, ...EFG_SUPPORTERS, ...EFG_STRIKE, ...EFG_LOST };
// 特性は「カード名/特性名」か「特性名」で引く（同じ名前・同じ文の特性を持つカードは、特性名だけで書ける）
const ABILITY_EFFECTS = { ...ABILITIES_BASE, ...ABILITIES_A, ...ABILITIES_B, ...ABILITIES_C, ...ABILITIES_TAGS, ...ABILITIES_MORE, ...ABILITIES_V, ...ABILITIES_LAST };

// カタログにはあるが、ルールをまだエンジンに入れていないポケモンの rule（今はない）
// これらは supported: false になり、デッキ構築・デッキの判定から外れる。ルールを実装したら、その rule をここから外す
export const UNIMPLEMENTED_RULES = new Set();

// ポケモンV の仲間（V・VMAX・VSTAR・V-UNION）。「ポケモンV」と書いてある効果の対象になる
export const V_RULES = ['v', 'vmax', 'vstar', 'vunion'];

export const TYPE_NAMES = {
    grass: '草',
    fire: '炎',
    water: '水',
    lightning: '雷',
    psychic: '超',
    fighting: '闘',
    darkness: '悪',
    metal: '鋼',
    dragon: 'ドラゴン',
    colorless: '無色'
};

export const TRAINER_TYPE_NAMES = {
    item: 'グッズ',
    supporter: 'サポート',
    stadium: 'スタジアム',
    tool: 'ポケモンのどうぐ'
};

export const RULE_TEXTS = {
    ex: 'ポケモンexがきぜつしたとき、相手はサイドを2枚とる。',
    mega: 'メガシンカexがきぜつしたとき、相手はサイドを3枚とる。',
    v: 'ポケモンVがきぜつしたとき、相手はサイドを2枚とる。',
    vmax: 'ポケモンVMAXがきぜつしたとき、相手はサイドを3枚とる。',
    vstar: 'ポケモンVSTARがきぜつしたとき、相手はサイドを2枚とる。',
    vunion: '対戦中に1回、自分の番に、自分のトラッシュにある4種類を組み合わせて、ベンチに出す。ポケモンV-UNIONがきぜつしたとき、相手はサイドを3枚とる。',
    radiant: 'かがやくポケモンは、デッキに1枚しか入れられない。'
};

// VSTARパワー：対戦中、自分はワザと特性を合わせて1回しか使えない（ワザ・特性の文の［対戦中、自分はVSTARパワーを1回しか使えない。］）
export const VSTAR_POWER_TEXT = '対戦中、自分はVSTARパワーを1回しか使えない。';
export const isVstarPowerText = text => typeof text === 'string' && text.normalize('NFKC').includes('VSTARパワーを1回しか使えない');

const isBasicEnergy = (card, type) => card.kind === 'energy' && card.basic && (!type || card.energyType === type);
const isBasicPokemon = card => card.kind === 'pokemon' && card.stage === 0;
const hasRule = card => Boolean(card.rule);
const isPokemonEx = card => card.rule === 'ex' || card.rule === 'mega';
const isPokemonV = card => V_RULES.includes(card.rule);

function buildAttack(card, attack) {
    const override = ATTACK_OVERRIDES[`${card.id}/${attack.name}`] ?? ATTACK_OVERRIDES[`${card.name}/${attack.name}`];
    if (override) return { ...attack, ...override, vstarPower: isVstarPowerText(attack.text), supported: true };
    const vstarPower = isVstarPowerText(attack.text);
    if (!attack.text) return { ...attack, supported: true };
    // 追加分の読み替え（attack-extra.js）は、元の読み替えに失敗したワザだけに使う
    const compiled = compileAttackText(attack.text) ?? extraWholeText(attack.text) ?? compileAttackText(attack.text, EXTRA_RULES)
        ?? TEXT_ATTACKS[attack.text.replace(/\s/g, '')];
    return compiled ? { ...attack, ...compiled, vstarPower, supported: true } : { ...attack, vstarPower, supported: false };
}

// 「いちげき」「れんげき」「フュージョン」のポケモンの印（card.strike：'single'・'rapid'・'fusion'）。TCGdex のデータにないので、Limitless TCG の検索から取った版の番号で補う
// V-UNION は、対戦中に1回、自分の番に、トラッシュにある同じ名前の4種類を組み合わせて、ベンチに出す（カードの「特別なルール」）
const UNION_PIECES = 4;
const unionPieces = (game, player, name) => [...new Map(player.discard
    .filter(inst => game.cardName(inst) === name && game.cardOf(inst).rule === 'vunion' && !game.isDiscardLocked(inst))
    .map(inst => [inst.id, inst])).values()];
const UNION_FROM_DISCARD = {
    label: card => `${card.name}を組み合わせてベンチに出す`,
    canUse: (game, player, inst) => {
        const name = game.cardName(inst);
        return !player.unionsUsed.includes(name) && player.bench.length < game.benchLimit(player) && unionPieces(game, player, name).length === UNION_PIECES;
    },
    use: (game, player, inst) => {
        const name = game.cardName(inst);
        const pieces = unionPieces(game, player, name).sort((a, b) => a.id.localeCompare(b.id));
        pieces.forEach(piece => game.removeCard(player.discard, piece));
        pieces.at(-1).form = 'union';
        const pokemon = game.createPokemon(pieces.at(-1));
        pokemon.cards = pieces;
        player.bench.push(pokemon);
        player.unionsUsed.push(name);
        game.log(`${player.name}はトラッシュの4枚を組み合わせて、${name}をベンチに出した`);
        game.event('bench', { player: player.id, pokemon: pokemon.id });
        game.hookAll('onPokemonBenched', player, pokemon);
    },
    cpuWants: () => true
};

const STRIKE_SETS = Object.entries(STRIKE_PRINTS).map(([strike, prints]) => [strike, new Set(prints)]);
const strikeOf = data => STRIKE_SETS.find(([, prints]) => (data.prints ?? []).some(print => prints.has(print)))?.[0] ?? null;

function buildPokemon(data) {
    const attacks = data.attacks.map(attack => buildAttack(data, attack));
    const abilityData = data.abilities?.[0] ?? null;
    // 追加分の特性（abilities-extra.js）は、名前で引けなかった特性だけに、文から作る
    const abilityEffect = abilityData ? (ABILITY_EFFECTS[`${data.name}/${abilityData.name}`] ?? ABILITY_EFFECTS[abilityData.name] ?? extraAbility(abilityData.text)
        ?? TEXT_ABILITIES[abilityData.text.replace(/\s/g, '')]) : null;
    const ability = abilityData ? { name: abilityData.name, text: abilityData.text, type: 'unknown', vstarPower: isVstarPowerText(abilityData.text), ...abilityEffect } : null;
    const supported = data.stage >= 0
        && !UNIMPLEMENTED_RULES.has(data.rule)
        && (data.stage === 0 || Boolean(data.evolvesFrom)) // 進化元がわからない進化ポケモン（TCGdex にない）は、進化できないので使えない
        && (data.abilities?.length ?? 0) <= 1
        && (!abilityData || Boolean(abilityEffect))
        && attacks.every(attack => attack.supported && !attack.cost.includes('unknown'));
    const { abilities, ...rest } = data;
    const card = { ...rest, tera: Boolean(data.tera), strike: strikeOf(data), ability, attacks, supported };
    // V-UNION は、たねポケモンでも進化ポケモンでもない（手札から出せない）
    return data.rule === 'vunion' ? { ...card, stage: null, fromDiscard: UNION_FROM_DISCARD } : card;
}

function buildTrainer(data) {
    const effect = TRAINER_EFFECTS[data.name];
    return { canPlay: () => true, play: () => {}, ...data, ...effect, strike: strikeOf(data), supported: Boolean(effect) && data.trainerType !== 'unknown' };
}

// 特殊エネルギー：{ provides(game, pokemon, inst) → タイプの配列（'any' はどのタイプにもなる）, hooks, onAttach(game, player, pokemon, inst) }
function buildEnergy(data) {
    if (data.basic) return { ...data, supported: true };
    const effect = ENERGY_EFFECTS[data.name];
    return { ...data, ...effect, strike: strikeOf(data), supported: Boolean(effect) };
}

const build = data => {
    if (data.kind === 'pokemon') return buildPokemon(data);
    if (data.kind === 'trainer') return buildTrainer(data);
    return buildEnergy(data);
};

export const CARDS = Object.fromEntries(CATALOG.map(data => [data.id, build(data)]));

// 版5までの対局で使う、直す前のカード（記録を同じに再現するため）
export const CARDS_BEFORE_6 = {
    'SV-P-155': {
        ...CARDS['SV-P-155'],
        attacks: [{ name: 'Attack', cost: ['lightning'], damage: 1, damageText: '1', text: '', supported: true }, CARDS['SV-P-155'].attacks[1]]
    }
};

// エクストラのカード（マーク E〜G）のうち、進化元の名前のカードがどれも使えないポケモンは、進化できないので使えない
// （進化の線を、元から順にたどる。化石のグッズも進化元になる。スタンダードのカードは、今までどおり見ない）
for (let changed = true; changed;) {
    changed = false;
    const usable = new Set(Object.values(CARDS).filter(card => card.supported).map(card => card.name));
    for (const card of Object.values(CARDS)) {
        if (card.kind === 'pokemon' && card.supported && card.stage > 0 && EXTRA_MARKS.includes(card.regulation) && !usable.has(card.evolvesFrom)) {
            card.supported = false;
            changed = true;
        }
    }
}

// 場では別の形で働くカード（たねポケモンとして出した化石など）の、その形の定義（「<ID>#<形>」。デッキ構築には出ない）
const FORMS = Object.fromEntries(Object.values(CARDS).filter(card => card.asPokemon).map(card => {
    const form = card.asPokemon;
    const id = `${card.id}#pokemon`;
    return [id, {
        id,
        kind: 'pokemon',
        name: card.name,
        stage: 0,
        evolvesFrom: null,
        hp: form.hp,
        type: form.type,
        weakness: form.weakness ?? null,
        resistance: form.resistance ?? null,
        retreat: form.retreat ?? 0,
        rule: null,
        noPrize: Boolean(form.noPrize), // きぜつしても、相手はサイドをとれない
        tera: false,
        regulation: card.regulation,
        prints: card.prints,
        formOf: card.id,
        ability: form.ability ?? null,
        attacks: form.attacks ?? [],
        supported: true
    }];
}));

// V-UNION の、場で組み合わせた形（「<どれかのID>#union」）。HP などは4枚に共通で、ワザは4枚ぶんすべて使える
for (const piece of Object.values(CARDS).filter(card => card.rule === 'vunion' && card.supported)) {
    const pieces = Object.values(CARDS).filter(card => card.rule === 'vunion' && card.name === piece.name).sort((a, b) => a.id.localeCompare(b.id));
    const { fromDiscard, ...base } = piece;
    FORMS[`${piece.id}#union`] = { ...base, id: `${piece.id}#union`, formOf: piece.id, attacks: pieces.flatMap(card => card.attacks) };
}

export function getCard(id) {
    const card = CARDS[id] ?? FORMS[id];
    if (!card) throw new Error(`不明なカード: ${id}`);
    return card;
}

// どの版の番号からでも、そのカードのIDを引けるようにする
const PRINT_TO_ID = new Map(Object.values(CARDS).flatMap(card => (card.prints ?? []).map(print => [print, card.id])));

// 前の版のカードID（'charmander' など）や、まとめた版の番号を、今のIDに読み替える。知らないIDはそのまま
export function resolveCardId(id) {
    if (Object.hasOwn(CARDS, id)) return id;
    if (Object.hasOwn(LEGACY_IDS, id)) return LEGACY_IDS[id];
    return PRINT_TO_ID.get(id) ?? id;
}

// 1進化ポケモンの名前 → その進化元（たねポケモン）の名前（ふしぎなアメで使う）
const BASE_OF_STAGE1 = new Map(Object.values(CARDS)
    .filter(card => card.kind === 'pokemon' && card.stage === 1 && card.evolvesFrom)
    .map(card => [card.name, card.evolvesFrom]));

export function baseOfStage1(name) {
    return BASE_OF_STAGE1.get(name) ?? null;
}

export { isBasicEnergy, isBasicPokemon, hasRule, isPokemonEx, isPokemonV };
