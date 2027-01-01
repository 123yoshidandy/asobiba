/**
 * ゲームの進行（ポケモンカードゲームの基本ルール）
 * DOM に依存しないので、ブラウザ・サーバー・テストのどこでも同じように動く
 *
 * 操作はすべて applyCommand(playerId, command) を通し、受け付けた操作だけを commands に記録する
 * 乱数はシード付きなので、Game.replay で記録から同じ状態を作り直せる
 *
 * カードの効果やターンの進行は「手順」の列（effectQueue）で進め、プレイヤーの選択待ち（pendingPrompt）の間は止める
 */

import { createRandom, shuffle } from './random.js';
import { getCard, isBasicEnergy, isBasicPokemon, isPokemonEx, baseOfStage1, TYPE_NAMES, resolveCardId, CARDS_BEFORE_6 } from './card-data.js';
import { validateDeck } from './deck-rules.js';

export const PRIZE_COUNT = 6;
export const BENCH_SIZE = 5;
export const OPENING_HAND = 7;
const CONFUSION_DAMAGE = 30;
const EVENT_LIMIT = 40; // 演出のために残す出来事の数
const POISON_DAMAGE = 10;
const BURN_DAMAGE = 20;
const WEAKNESS_MULTIPLIER = 2;
const RESISTANCE_REDUCTION = 30;

export const CONDITION_NAMES = {
    asleep: 'ねむり',
    paralyzed: 'マヒ',
    confused: 'こんらん',
    poisoned: 'どく',
    burned: 'やけど'
};

const newTurnState = () => ({
    energyAttached: false,
    supporterPlayed: false,
    supporterNames: [], // この番に使ったサポートの名前と、カードのID
    supporterIds: [],
    stadiumPlayed: false,
    stadiumUsed: false,
    retreated: false,
    attacked: false,
    abilitiesUsed: [], // 特性を使ったポケモンのID
    abilityNamesUsed: [], // 使った特性の名前（「この番、すでに別の〜を使っていたなら」に使う）
    abilityUseCount: {} // ポケモンのID → この番に特性を使った回数（何回でも使える特性のため）
});

// 記録の再現の結果が変わる直しは、版を上げて、新しい対局だけに効かせる（版のない保存・部屋は 1）
// 2：にげるときは枚数でなく何個ぶんかで払う。マリガンの追加は回数の差。同時の決着は、満たした条件が多い側の勝ち
// 3：カードの文どおりの直し（followsCardText で分ける）
// 4：出せるポケモン・エネルギーの個数・どうぐの枚数・選べる数・とったサイドの記録など、細かい文どおりの直し（followsCardDetails で分ける）
// 5：カードの文との照合で見つかった直し（追加のサイド・特殊状態の回復・自分のベンチへのダメージ・エネルギーの数え方など。followsCardReview で分ける）
// 6：特殊状態の名前の取り出し方・タイカイデンex のワザ・れんげきエネルギーのタイプ・確認の答え方（followsCardRecheck で分ける）
// 7：グッズ・サポートの文との読み合わせで見つかった直し（followsCardReading で分ける）
// 8：ワザ・特性で、トラッシュから「まで選ぶ」ときは、候補があれば1枚以上（followsCardPickup で分ける）
export const RULES_VERSION = 8;

// 選んだエネルギー（units は1枚ずつの何個ぶんか、indices は選んだ番号）が、need 個ぶんに足り、どの1枚を外しても足りなくなるか
export function paysExactly(units, indices, need) {
    const total = indices.reduce((sum, index) => sum + units[index], 0);
    return total >= need && indices.every(index => total - units[index] < need);
}

// エネルギー1個ぶん（'any' はどのタイプにも、'water|fighting' はどちらかになる）が、type として数えられるか
const unitMatches = (unit, type) => unit === 'any' || unit.split('|').includes(type);

// そのカードが持ちうる、いるだけで働く効果の名前（特性・どうぐ・エネルギー・スタジアム。ワザで得る特性と、ポケモンとして出す形もふくむ）
const HOOK_NAMES = new Map();
export function hookNamesOf(id) {
    let names = HOOK_NAMES.get(id);
    if (names === undefined) {
        const found = new Set();
        const cards = [getCard(id)];
        try {
            cards.push(getCard(`${id}#pokemon`));
        } catch {
            // ポケモンとして出す形がないカード
        }
        for (const card of cards) {
            for (const hooks of [card.hooks, card.ability?.hooks, ...(card.attacks ?? []).map(attack => attack.grants?.hooks)]) {
                if (hooks) Object.keys(hooks).forEach(name => found.add(name));
            }
        }
        names = [...found];
        HOOK_NAMES.set(id, names);
    }
    return names;
}

// いるだけで働く効果を集めるときの、カードごとの控え（カードの定義は変わらないので、覚えておく）
//   カードの定義は形がまちまちで、毎回読むと遅いので、同じ形にそろえる
const HOOK_INFO = new Map();
function hookInfoOf(inst) {
    const key = inst.form ? `${inst.id}#${inst.form}` : inst.id;
    let info = HOOK_INFO.get(key);
    if (info === undefined) {
        const card = getCard(key);
        info = { card, ability: card.ability?.hooks ?? null, hooks: card.hooks ?? null };
        HOOK_INFO.set(key, info);
    }
    return info;
}

// sfc32。4語の状態をその場で進める
function sfc32(words) {
    const [a, b, c, d] = words;
    const t = (a + b + d) >>> 0;
    words[0] = (b ^ (b >>> 9)) >>> 0;
    words[1] = (c + (c << 3)) >>> 0;
    words[2] = (((c << 21) | (c >>> 11)) + t) >>> 0;
    words[3] = (d + 1) >>> 0;
    return t / 4294967296;
}

// salt（3語）があれば、seed と合わせた4語の乱数にする（オンライン用。配り方を推し量りにくくする）
function saltedRandom(seed, salt) {
    const words = [seed, ...salt.map(word => word >>> 0)];
    for (let i = 0; i < 12; i++) sfc32(words);
    return () => sfc32(words);
}

export default class Game {
    // players: [{ name, isCPU }] / options: { seed, decks: [[カードID...], [カードID...]] }
    // decks を渡さなければ、各プレイヤーが { type: 'deck' } でデッキを決めてから始める（オンライン対戦）
    constructor(players, { seed = 0, decks = null, rules = RULES_VERSION, level = 'normal', salt = null } = {}) {
        if (players.length !== 2) throw new Error('プレイヤーは2人です');
        if (decks) {
            if (decks.length !== 2) throw new Error('デッキが2つ必要です');
            decks = decks.map(deck => deck?.map(resolveCardId) ?? deck);
            decks.forEach(deck => {
                if (!deck.some(id => isBasicPokemon(getCard(id)))) throw new Error('デッキにたねポケモンがありません');
            });
        }
        this.seed = seed >>> 0;
        this.rules = rules;
        this.level = level; // CPU の強さ（cpu-player.js。ないもの＝前の保存・オンラインは、ふつう）
        this.random = salt ? saltedRandom(this.seed, salt) : createRandom(this.seed);
        this.decks = decks ? [...decks] : [null, null];
        this.players = players.map((player, id) => ({
            id,
            name: player.name,
            isCPU: Boolean(player.isCPU),
            deck: [],
            hand: [],
            discard: [],
            lostZone: [], // ロストゾーン（置いたカードは、対戦中にもどらない）
            prizes: [],
            active: null,
            bench: [],
            turnsTaken: 0,
            mulligans: 0,
            vstarUsed: false, // VSTARパワー（ワザ・特性）を、対戦中の1回ぶん使ったか
            unionsUsed: [], // 対戦中に1回だけ場に出せる V-UNION の、出した名前
            extraTurn: false, // この番が終わったら、もう1回自分の番を始める
            effects: [], // プレイヤーにかかる効果（グッズが使えない、など）{ kind, untilTurn }
            knockedOutByAttackTurn: -1, // 相手の番に、ワザのダメージで自分のポケモンがきぜつした番と、その名前
            knockedOutByAttackNames: [],
            knockedOutByAttackTypes: [], // 同じく、きぜつしたポケモンのタイプ
            knockedOutOnOpponentTurn: -1, // 相手の番に、理由を問わず自分のポケモンがきぜつした番
            knockedOutTurn: -1, // 理由を問わず、自分のポケモンがきぜつした番と、その名前
            knockedOutNames: []
        }));
        this.phase = 'setup'; // deck（デッキを決める）→ setup → main → end
        this.turn = 0;
        this.current = 0;
        this.firstPlayer = null;
        this.stadium = null; // { inst, owner }
        this.turnState = newTurnState();
        this.effectQueue = [];
        this.pendingPrompt = null;
        this.promptCount = 0;
        this.commands = [];
        this.logs = [];
        this.events = []; // 演出のための出来事（{ seq, type, ... }。最近の EVENT_LIMIT 件）
        this.eventSeq = 0;
        this.winner = null; // プレイヤーのID、引き分けは 'draw'
        this.endReason = null;
        this.trainerInPlay = null; // 効果を使っている途中のトレーナーズ（{ player, inst }）
        this.lastError = null;
        this.nextUid = 1;
    }

    // ===== 準備 =====

    // ルールの版3からの直し（カードの文どおりの動き）を使うか。版2までの対局は、記録を同じに再現するため前の動きのまま
    get followsCardText() {
        return this.rules >= 3;
    }

    // ルールの版4からの直し（出せるポケモン・エネルギーの個数・どうぐの枚数・選べる数など）を使うか
    get followsCardDetails() {
        return this.rules >= 4;
    }

    // ルールの版5からの直し（カードの文との照合で見つかったもの）を使うか
    get followsCardReview() {
        return this.rules >= 5;
    }

    // ルールの版6からの直しを使うか
    get followsCardRecheck() {
        return this.rules >= 6;
    }

    // ルールの版7からの直しを使うか
    get followsCardReading() {
        return this.rules >= 7;
    }

    // ルールの版8からの直し（ワザ・特性でトラッシュから選ぶ枚数）を使うか
    get followsCardPickup() {
        return this.rules >= 8;
    }

    setup() {
        if (this.decks.some(deck => !deck)) {
            this.phase = 'deck';
            return;
        }
        this.beginSetup();
    }

    // デッキを決める（両者がそろったら準備を始める）
    submitDeck(player, cards) {
        this.decks[player.id] = cards.map(resolveCardId); // まとめられた版の番号（途中の対局の記録など）は、今の番号に読み替える
        this.log(`${player.name}はデッキを決めた`);
        if (this.decks.every(Boolean)) {
            this.phase = 'setup';
            this.beginSetup();
        }
    }

    beginSetup() {
        this.players.forEach((player, index) => {
            player.deck = this.decks[index].map(id => ({ uid: `c${this.nextUid++}`, id }));
            shuffle(player.deck, this.random);
        });
        this.effectQueue.push(
            () => this.decideFirstPlayer(),
            () => this.players.forEach(player => this.drawOpeningHand(player)),
            () => this.promptSetupPokemon(this.players[0]),
            () => this.promptSetupPokemon(this.players[1]),
            () => this.revealSetup(),
            () => this.promptMulliganDraws(),
            () => this.startTurn(this.firstPlayer)
        );
        this.processEffects();
    }

    // コインを投げて、勝った人が先攻・後攻を選ぶ
    decideFirstPlayer() {
        const winner = this.players[this.random() < 0.5 ? 0 : 1];
        this.log(`コイントスで${winner.name}が勝った`);
        this.promptChoose({
            player: winner,
            options: ['先攻', '後攻'],
            title: 'コイントスに勝った。先攻・後攻を選ぶ（先攻は最初の番にワザとサポートを使えない）',
            purpose: 'first-player',
            callback: ([index]) => {
                this.firstPlayer = index === 0 ? winner.id : 1 - winner.id;
                this.log(`${this.players[this.firstPlayer].name}の先攻`);
            }
        });
    }

    // 7枚引き、たねポケモンがなければ引き直す（マリガン）
    drawOpeningHand(player) {
        for (;;) {
            this.draw(player, OPENING_HAND, { silent: true });
            if (player.hand.some(inst => isBasicPokemon(this.cardOf(inst)))) break;
            player.mulligans++;
            this.log(`${player.name}の手札にたねポケモンがないので、引き直した（${player.mulligans}回目）`);
            player.deck.push(...player.hand);
            player.hand = [];
            shuffle(player.deck, this.random);
        }
        this.log(`${player.name}は手札を${OPENING_HAND}枚引いた`);
    }

    // バトル場とベンチに、たねポケモンをウラで出す
    promptSetupPokemon(player) {
        // 特性で、たねポケモン以外もウラにしてバトル場に出せることがある（ability.setupAsActive）
        // 対戦準備でだけ、たねポケモンとして出せるグッズ（カビゴンドール。setupAsPokemon）も選べる
        const setupCards = () => player.hand.filter(inst => isBasicPokemon(this.cardOf(inst)) || this.cardOf(inst).setupAsPokemon);
        const activeCandidates = player.hand.filter(inst => isBasicPokemon(this.cardOf(inst)) || this.cardOf(inst).setupAsPokemon || this.cardOf(inst).ability?.setupAsActive);
        const place = inst => {
            if (this.cardOf(inst).setupAsPokemon) inst.form = 'pokemon';
            return this.createPokemon(inst, { faceDown: true });
        };
        this.promptCards({
            player,
            cards: activeCandidates,
            min: 1,
            max: 1,
            title: 'バトル場に出すたねポケモンを選ぶ',
            purpose: 'setup-active',
            callback: ([inst]) => {
                this.removeCard(player.hand, inst);
                player.active = place(inst);
                const rest = setupCards();
                if (rest.length === 0) return;
                this.promptCards({
                    player,
                    cards: rest,
                    min: 0,
                    max: Math.min(BENCH_SIZE, rest.length),
                    title: 'ベンチに出すたねポケモンを選ぶ',
                    purpose: 'setup-bench',
                    callback: selected => {
                        selected.forEach(benchInst => {
                            this.removeCard(player.hand, benchInst);
                            player.bench.push(place(benchInst));
                        });
                    }
                });
            }
        });
    }

    // サイドを置き、出したポケモンをオモテにする
    revealSetup() {
        this.players.forEach(player => {
            player.prizes = player.deck.splice(0, PRIZE_COUNT);
            this.inPlay(player).forEach(pokemon => { pokemon.faceDown = false; });
            const names = this.inPlay(player).map(pokemon => this.topCard(pokemon).name);
            this.log(`${player.name}：${names[0]}がバトル場${names.length > 1 ? `、${names.slice(1).join('・')}がベンチ` : ''}`);
        });
    }

    // 相手がマリガンした回数まで、追加で引ける
    promptMulliganDraws() {
        // 両者が引き直した回は数えない（相手が自分より多く引き直した回数まで）
        const extra = player => this.opponentOf(player).mulligans - (this.rules >= 2 ? player.mulligans : 0);
        const steps = this.players
            .filter(player => extra(player) > 0 && player.deck.length > 0)
            .map(player => () => {
                const max = Math.min(extra(player), player.deck.length);
                this.promptChoose({
                    player,
                    options: Array.from({ length: max + 1 }, (_, count) => `${count}枚`),
                    title: '相手のマリガンの回数まで、追加で引けます',
                    purpose: 'mulligan-draw',
                    callback: ([count]) => { if (count > 0) this.draw(player, count); }
                });
            });
        this.runNext(...steps);
    }

    // ===== 手番の進行 =====

    startTurn(playerId) {
        this.betweenTurns = false;
        this.phase = 'main';
        this.turn++;
        this.current = playerId;
        this.turnState = newTurnState();
        const player = this.players[playerId];
        player.turnsTaken++;
        this.log(`— ${this.turn}ターン目 ・ ${player.name}の番 —`);
        if (player.deck.length === 0) {
            this.endGame(this.opponentOf(player).id, 'deckout', `${player.name}は山札を引けなかった`);
            return;
        }
        const [top] = player.deck;
        this.draw(player, 1);
        this.offerTurnDrawAbility(player, top);
    }

    // 番のはじめに引いたカードの特性（ability.onTurnDraw。きんきゅうエントリー）。相手には、選んでいることしか見えない
    offerTurnDrawAbility(player, inst) {
        const card = this.cardOf(inst);
        const ability = card.ability;
        const room = () => player.hand.includes(inst) && player.bench.length < this.benchLimit(player);
        if (!ability?.onTurnDraw || !room()) return;
        this.runNext(() => room() && this.promptConfirm({
            player, title: `特性「${ability.name}」を使いますか？`, card: inst.id, purpose: `ability-${card.id}`, cpuAnswer: () => true,
            callback: yes => {
                if (!yes || !room()) return;
                this.log(`${card.name}の特性「${ability.name}」`);
                this.withSource({ player, kind: 'ability', card }, () => ability.onTurnDraw(this, player, inst));
            }
        }));
    }

    // 番の終わり：ポケモンチェック → きぜつの確認 → 相手の番
    queueEndOfTurn() {
        this.effectQueue.push(
            () => this.hookAll('onTurnEnd', this.players[this.current]),
            () => this.pokemonCheckup(),
            () => this.checkKnockouts(),
            () => {
                const player = this.players[this.current];
                if (!player.extraTurn) {
                    this.startTurn(1 - this.current);
                    return;
                }
                player.extraTurn = false;
                this.postponeOpponentTurnEffects();
                this.log(`${player.name}は、もう1回自分の番を始める`);
                this.startTurn(player.id);
            }
        );
    }

    // 番をもう1回始めるときは、「次の相手の番」まで残る効果（この番の次の番まで）を、1番ぶん後ろにずらす
    postponeOpponentTurnEffects() {
        const shift = effect => { if (effect.untilTurn === this.turn + 1) effect.untilTurn++; };
        this.players.forEach(player => {
            player.effects.forEach(shift);
            this.inPlay(player).forEach(pokemon => pokemon.effects.forEach(shift));
        });
    }

    // ポケモンチェック：どく・やけど・ねむり・マヒ（手番のプレイヤーから）
    pokemonCheckup() {
        this.betweenTurns = true; // 次の番を始めるまでは、どちらの番でもない
        [this.current, 1 - this.current].forEach(playerId => {
            const pokemon = this.players[playerId].active;
            if (!pokemon) return;
            const name = this.topCard(pokemon).name;
            // 特殊状態にならない効果がかかっているなら、受けている特殊状態は回復する
            ['poisoned', 'burned'].forEach(condition => { if (pokemon[condition] && this.conditionBlocked(pokemon, condition)) pokemon[condition] = false; });
            if (pokemon.rotation && this.conditionBlocked(pokemon, pokemon.rotation)) pokemon.rotation = null;
            if (pokemon.poisoned) {
                const poison = (pokemon.poisonDamage ?? POISON_DAMAGE) + this.hookSum('poisonDamage', pokemon);
                pokemon.damage += poison;
                this.log(`${name}はどくで${poison}ダメージ`);
            }
            if (pokemon.burned) {
                const burn = BURN_DAMAGE + this.hookSum('burnDamage', pokemon);
                pokemon.damage += burn;
                this.log(`${name}はやけどで${burn}ダメージ`);
                // コインは投げるが、特性（オーバーヒーター）があれば回復しない
                if (this.flipCoin(null) && !this.hookAny('keepsBurn', pokemon)) {
                    pokemon.burned = false;
                    this.log(`${name}のやけどが治った`);
                }
            }
            // ねむりで投げるコインが増えていたら（sleepCoins）、すべてオモテのときだけ回復する
            if (pokemon.rotation === 'asleep' && Array.from({ length: Math.max(pokemon.sleepCoins ?? 1, this.hookAny('sleepCoins', pokemon) ?? 1) }, () => this.flipCoin(null)).every(Boolean)) {
                pokemon.rotation = null;
                this.log(`${name}は目を覚ました`);
            }
            if (pokemon.rotation === 'paralyzed' && playerId === this.current) {
                pokemon.rotation = null;
                this.log(`${name}のマヒが治った`);
            }
        });
        this.hookAll('onCheckup');
        this.players.forEach(player => {
            player.effects = player.effects.filter(effect => effect.untilTurn > this.turn);
            this.inPlay(player).forEach(pokemon => {
                pokemon.effects = pokemon.effects.filter(effect => effect.untilTurn > this.turn);
            });
        });
    }

    // HP がなくなったポケモンをきぜつさせ、サイドを取り、勝敗とバトル場の補充を確かめる
    checkKnockouts() {
        if (this.phase === 'end') return;
        this.enforceStateChecks();
        const knocked = [];
        this.players.forEach(player => this.inPlay(player).forEach(pokemon => {
            if (pokemon.damage < this.maxHp(pokemon)) return;
            // 特性などで、きぜつせずに残ることがある（フック preventKnockout がダメージを直して true を返す）
            if (this.hookAny('preventKnockout', pokemon, player, { byAttack: Boolean(this.resolvingAttack) })) return;
            knocked.push({ player, pokemon });
        }));
        const prizeSteps = [];
        // いまきぜつするポケモン。サイドをとる前に場を離れるものとして扱う（ロストブロックが、並び順で変わらないように）
        this.leaving = new Set(knocked.map(({ pokemon }) => pokemon));
        knocked.forEach(({ player, pokemon }) => {
            const card = this.topCard(pokemon);
            this.log(`${player.name}の${card.name}はきぜつした`);
            // byAttack は「相手のポケモンのワザで」。自分のワザの反動などでのきぜつは入れない（カードの文は「相手のポケモンからワザのダメージを受けて」）
            const ownAttack = this.followsCardText && this.currentAttack?.player === player;
            const info = { byAttack: Boolean(this.resolvingAttack) && !ownAttack };
            // きぜつの理由を問わず、きぜつした番と名前を残す（バトル場に出すポケモンを選ぶときの題に使う）
            if (player.knockedOutTurn !== this.turn) player.knockedOutNames = [];
            player.knockedOutTurn = this.turn;
            player.knockedOutNames.push(card.name);
            // 「前の相手の番に、自分のポケモンがきぜつしていた」に使う記録は、相手の番のきぜつだけを残す
            // 自分の番のきぜつ（自分のカースドボムなど）で上書きすると、同じ番のうちに前の相手の番の記録が消える（#29）
            // 番の終わりのポケモンチェックは、番が切り替わる前なので、その番のきぜつとして数える
            if (player.id !== this.current) {
                player.knockedOutOnOpponentTurn = this.turn;
                if (this.resolvingAttack) {
                    if (player.knockedOutByAttackTurn !== this.turn) {
                        player.knockedOutByAttackNames = [];
                        player.knockedOutByAttackTypes = [];
                    }
                    player.knockedOutByAttackTypes.push(...this.typesOf(pokemon));
                    player.knockedOutByAttackTurn = this.turn;
                    player.knockedOutByAttackNames.push(card.name);
                }
            }
            const prizes = card.noPrize ? 0 : Math.max(0, this.prizeValue(card) + (pokemon.bonusPrizes ?? 0) + this.hookSum('prizeModifier', pokemon, player, info));
            this.hookAll('onKnockout', pokemon, player, info);
            this.event('knockout', { player: player.id, pokemon: pokemon.id });
            // きぜつしたポケモンを、トラッシュせずにロストゾーンに置くスタジアム（ロストシティ。ポケモンでないカードはトラッシュ）
            const lostPokemon = Boolean(this.hookAny('lostOnKnockout', pokemon));
            // 相手のワザのダメージできぜつしたら、トラッシュせず手札にもどる特性（くちないさいぼう）
            const toHand = !lostPokemon && info.byAttack && Boolean(card.ability?.returnsOnKnockout) && !this.abilitySuppressed(pokemon)
                && pokemon.damageTakenLog?.turn === this.turn && !this.hookAny('blockReturnToHand', pokemon);
            this.removeFromPlay(player, pokemon, { lostPokemon, toHand });
            const taker = this.opponentOf(player);
            const count = Math.min(prizes, taker.prizes.length);
            const taken = taker.prizes.splice(0, count);
            // 自分の番にとったサイドの枚数（「前の相手の番に、相手がとったサイドの枚数」に使う）
            // 相手の番にとったもの（相手のカースドボムなど）は数えない。上書きすると、前の番の記録が消える（#29）
            if (taker.id === this.current) {
                taker.prizesTakenLog = { turn: this.turn, count: (taker.prizesTakenLog?.turn === this.turn ? taker.prizesTakenLog.count : 0) + count };
            }
            prizeSteps.push(...this.receivePrizes(taker, taken, () => {
                this.log(`${taker.name}はサイドを${count}枚取った（残り${taker.prizes.length}枚）`);
                if (count > 0) this.event('prize', { player: taker.id, count });
            }));
        });

        this.leaving = null;

        // きぜつがなくても、効果でポケモンが場からいなくなることがある（手札にもどす、など）
        if (this.checkWinner()) return;

        // バトル場が空いたら、ベンチから出す（手番でないプレイヤーから）
        const steps = [1 - this.current, this.current]
            .map(id => this.players[id])
            .filter(player => !player.active)
            .map(player => () => this.promptPromote(player));
        this.runNext(...prizeSteps, ...steps);
    }

    // とったサイド（prizes からは除いてある）を手札に加える。announce は、とったことの知らせ
    // ロストブロックがあれば、手札ではなくロストゾーンに置く。手札に加える前に使える特性（ラッキーボーナス）の続きを返す
    receivePrizes(taker, taken, announce) {
        const faceDown = taken.filter(inst => !inst.faceUp);
        taken.forEach(inst => { delete inst.faceUp; }); // 手札に加えたら、オモテのサイドではなくなる
        if (taken.length && this.hookAny('prizesToLostZone', taker)) {
            taker.lostZone.push(...taken);
            announce();
            this.log(`${taker.name}のとったサイドの${taken.map(inst => this.cardName(inst)).join('と')}は、ロストゾーンに置かれた`);
            return [];
        }
        taker.hand.push(...taken);
        announce();
        this.log(`サイドから${taken.map(inst => this.cardName(inst)).join('と')}を手札に加えた`, { to: taker.id });
        // 「自分の番に」なので、相手の番やポケモンチェックで取ったサイドでは使えない
        if (taker.id !== this.current || this.betweenTurns) return [];
        return faceDown.filter(inst => this.cardOf(inst).ability?.onPrizeTaken).map(inst => () => {
            const card = this.cardOf(inst);
            const room = () => taker.hand.includes(inst) && taker.bench.length < this.benchLimit(taker);
            if (!room()) return;
            this.promptConfirm({
                player: taker, title: `特性「${card.ability.name}」を使いますか？`, card: inst.id, purpose: `ability-${card.id}`, cpuAnswer: () => true,
                callback: yes => {
                    if (!yes || !room()) return;
                    this.log(`${card.name}の特性「${card.ability.name}」`);
                    this.withSource({ player: taker, kind: 'ability', card }, () => card.ability.onPrizeTaken(this, taker, inst));
                }
            });
        });
    }

    // 手札のカードを、そのままベンチに出す（特性で出すとき）
    benchFromHand(player, inst) {
        this.removeCard(player.hand, inst);
        const pokemon = this.createPokemon(inst);
        player.bench.push(pokemon);
        this.log(`${player.name}は${this.cardName(inst)}をベンチに出した`);
        this.announceBenched(player, pokemon);
    }

    // サイドを取り切った・相手の場にポケモンがいない、を確かめる。決着したら true
    checkWinner() {
        // 満たした条件の数。両者が同時に満たしたら、多い側の勝ち（同じ数なら引き分け）
        const counts = this.players.map(player =>
            Number(player.prizes.length === 0) + Number(this.inPlay(this.opponentOf(player)).length === 0));
        const wins = counts.map(count => count > 0);
        if (wins[0] && wins[1] && (this.rules < 2 || counts[0] === counts[1])) {
            this.endGame('draw', 'both', '両者が同時に勝利条件を満たした');
            return true;
        }
        if (!wins[0] && !wins[1]) return false;
        const winner = counts[0] >= counts[1] ? (wins[0] ? 0 : 1) : 1;
        const loser = this.players[1 - winner];
        const reason = this.players[winner].prizes.length === 0 ? 'prizes' : 'nopokemon';
        this.endGame(winner, reason, reason === 'prizes'
            ? `${this.players[winner].name}がサイドをすべて取った`
            : `${loser.name}の場にポケモンがいなくなった`);
        return true;
    }

    promptPromote(player) {
        if (player.active || player.bench.length === 0 || this.phase === 'end') return;
        this.promptPokemon({
            player,
            pokemon: player.bench,
            min: 1,
            max: 1,
            // きぜつで空いたなら、理由を添える（なぜ選ぶのかがわかるように）
            title: player.knockedOutTurn === this.turn && player.knockedOutNames?.length
                ? `${player.knockedOutNames.at(-1)}がきぜつした。次にバトル場に出すポケモンを選ぶ`
                : 'バトル場に出すポケモンを選ぶ',
            purpose: 'promote',
            callback: ([pokemon]) => {
                this.removeCard(player.bench, pokemon);
                player.active = pokemon;
                pokemon.movedToActiveTurn = this.turn;
                this.log(`${player.name}は${this.topCard(pokemon).name}をバトル場に出した`);
                this.event('switch', { player: player.id, pokemon: pokemon.id });
                if (this.phase === 'main' && player.id === this.current) this.triggerAbility(player, pokemon, 'onActive');
                this.hookAll('onPokemonToActive', player, pokemon);
            }
        });
    }

    endGame(winner, reason, message) {
        if (this.trainerInPlay) {
            this.trainerInPlay.player.discard.push(this.trainerInPlay.inst);
            this.trainerInPlay = null;
        }
        this.phase = 'end';
        this.winner = winner;
        this.endReason = reason;
        this.effectQueue = [];
        this.pendingPrompt = null;
        this.log(message);
        this.log(winner === 'draw' ? '引き分け' : `${this.players[winner].name}の勝ち`);
    }

    // ===== 操作 =====
    //   { type: 'deck', cards, format }       デッキを決める（カードIDの配列。オンライン対戦の最初だけ。format は 'standard'（なければこちら）か 'extra'）
    //   { type: 'playBasic', uid }            たねポケモンをベンチに出す
    //   { type: 'evolve', uid, target }       手札のポケモンで進化させる（target は場のポケモンのID）
    //   { type: 'attachEnergy', uid, target } エネルギーをつける（1ターンに1回）
    //   { type: 'playTrainer', uid, target }  トレーナーズを使う（target はポケモンのどうぐのつけ先）
    //   { type: 'useAbility', target }        場のポケモンの特性を使う
    //   { type: 'useHandAbility', uid }       手札にあるときに使える特性を使う（「このカードが手札にあるなら、ベンチに出す」など）
    //   { type: 'useDiscardAction', uid }     トラッシュにあるカードの効果を使う（ふっかつのほのお・ザクロ・V-UNION）
    //   { type: 'useStadium' }                スタジアムの効果を使う
    //     useAbility の from：'tool' なら、どうぐで使えるようになった特性（VSTARパワー）
    //   { type: 'retreat', target }           にげる（target は入れ替えるベンチポケモン）
    //   { type: 'attack', index, pokemon }    バトルポケモンのワザを使う（番が終わる）。pokemon は、ベンチから使えるワザを使うベンチポケモン
    //   { type: 'endTurn' }                   番を終える
    //   { type: 'answer', answer }            選択に答える（cards・pokemon・choose はインデックスの配列、confirm は真偽値）
    //   { type: 'concede' }                   降参する（相手の勝ちで決着する）
    //   { type: 'proxy' }                     CPU に替えた席を、以後CPUが代わりに操作する（オンライン対戦のサーバーだけが送る）
    applyCommand(playerId, command) {
        this.lastError = null;
        const player = this.players[playerId];
        if (!player || !command) return this.reject('不明な操作です');

        let accepted = false;
        const main = () => this.checkMain(player);
        switch (command.type) {
            case 'deck': accepted = this.run(this.checkDeck(player, command.cards, command.format), () => this.submitDeck(player, command.cards)); break;
            case 'playBasic': accepted = this.run(main() ?? this.checkPlayBasic(player, command.uid), () => this.playBasic(player, command.uid)); break;
            case 'evolve': accepted = this.run(main() ?? this.checkEvolve(player, command.uid, command.target), () => this.evolve(player, command.uid, command.target)); break;
            case 'attachEnergy': accepted = this.run(main() ?? this.checkAttachEnergy(player, command.uid, command.target), () => this.attachEnergy(player, command.uid, command.target)); break;
            case 'playTrainer': accepted = this.run(main() ?? this.checkPlayTrainer(player, command.uid, command.target), () => this.playTrainer(player, command.uid, command.target)); break;
            case 'useAbility': accepted = this.run(main() ?? this.checkAbility(player, command.target, command.from), () => this.useAbility(player, command.target, command.from)); break;
            case 'useHandAbility': accepted = this.run(main() ?? this.checkHandAbility(player, command.uid), () => this.useHandAbility(player, command.uid)); break;
            case 'useDiscardAction': accepted = this.run(main() ?? this.checkDiscardAction(player, command.uid), () => this.useDiscardAction(player, command.uid)); break;
            case 'useStadium': accepted = this.run(main() ?? this.checkStadium(player), () => this.useStadium(player)); break;
            case 'retreat': accepted = this.run(main() ?? this.checkRetreat(player, command.target), () => this.retreat(player, command.target)); break;
            case 'attack': accepted = this.run(main() ?? this.checkAttack(player, command.index, command.pokemon), () => this.attack(player, command.index, command.pokemon)); break;
            case 'endTurn': accepted = this.run(main(), () => this.endTurn()); break;
            case 'answer': accepted = this.run(this.checkAnswer(player, command.answer), () => this.resolvePrompt(command.answer)); break;
            case 'concede': accepted = this.run(this.phase === 'end' ? 'もう決着しています' : null, () => this.endGame(this.opponentOf(player).id, 'concede', `${player.name}は降参した`)); break;
            case 'proxy': accepted = this.run(player.isCPU || this.phase === 'end' ? 'できません' : null, () => this.startProxy(player)); break;
            default: this.reject('不明な操作です');
        }
        if (accepted) this.commands.push({ playerId, ...command });
        return accepted;
    }

    // 判定（error が null なら受け付ける）→ 実行 → 手順を進める。判定は状態を変えない
    run(error, action) {
        if (error) return this.reject(error);
        action();
        this.processEffects();
        this.cureConditions();
        // どうぐやスタジアムがなくなって最大HPやベンチの上限が下がったときは、番の終わりを待たずに、きぜつ・ベンチの超過を確かめる
        if (this.phase === 'main' && !this.pendingPrompt && this.effectQueue.length === 0 && this.needsStateCheck()) {
            this.checkKnockouts();
            this.processEffects();
        }
        return true;
    }

    needsStateCheck() {
        return this.players.some(player => player.bench.length > this.benchLimit(player)
            || this.inPlay(player).some(pokemon => pokemon.damage >= this.maxHp(pokemon)
                || pokemon.energies.some(inst => this.misplacedEnergy(pokemon, inst))
                // 版5から：特性がなくなって、2枚目のどうぐをつけられなくなったときも、すぐに確かめる
                || (this.followsCardReview && this.hasExtraTools(pokemon))));
    }

    misplacedEnergy(pokemon, inst) {
        const card = this.cardOf(inst);
        return Boolean(card.canAttachTo) && !card.canAttachTo(this, pokemon);
    }

    reject(message) {
        this.lastError = message;
        return false;
    }

    static replay(players, options, commands) {
        const game = new Game(players, { ...options, rules: options.rules ?? 1 });
        game.setup();
        commands.forEach(({ playerId, ...command }, index) => {
            if (!game.applyCommand(playerId, command)) {
                throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            }
        });
        return game;
    }

    startProxy(player) {
        player.isCPU = true;
        this.log(`${player.name}の席は、ここからCPUが代わりに操作します`);
    }

    // ===== 操作の判定（状態を変えない。だめなら理由の文字列を返す） =====

    checkDeck(player, cards, format) {
        if (this.phase !== 'deck') return '今はデッキを決められません';
        if (this.decks[player.id]) return 'デッキはもう決めました';
        return validateDeck(Array.isArray(cards) ? cards.map(resolveCardId) : cards, format);
    }

    checkMain(player) {
        if (this.phase !== 'main') return '今はその操作はできません';
        if (this.pendingPrompt) return '選択を完了してください';
        if (player.id !== this.current) return 'あなたの番ではありません';
        return null;
    }

    findInHand(player, uid) {
        return player.hand.find(inst => inst.uid === uid) ?? null;
    }

    checkPlayBasic(player, uid) {
        const inst = this.findInHand(player, uid);
        if (!inst || !isBasicPokemon(this.cardOf(inst))) return 'たねポケモンを選んでください';
        if (player.bench.length >= this.benchLimit(player)) return 'ベンチがいっぱいです';
        if (this.cardOf(inst).ability?.cannotPlayFromHand) return `${this.cardName(inst)}は手札から出せません`;
        const blocked = this.hookAny('blockPlayPokemon', player, this.cardOf(inst));
        if (blocked) return typeof blocked === 'string' ? blocked : '今はポケモンを出せません';
        return null;
    }

    checkEvolve(player, uid, targetId) {
        const inst = this.findInHand(player, uid);
        const card = inst && this.cardOf(inst);
        if (card?.rule === 'vunion') return 'V-UNION は、トラッシュに4枚そろうと組み合わせて出せます';
        if (!card || card.kind !== 'pokemon' || card.stage === 0) return '進化ポケモンを選んでください';
        const target = this.ownPokemon(player, targetId);
        if (!target) return '進化させるポケモンを選んでください';
        if (card.ability?.cannotPlayFromHand) return `${card.name}は手札から出せません`;
        // 特性などで、進化元の名前と違うポケモンにのせて進化できることがある（フック allowEvolveOnto）
        if (this.topCard(target).name !== card.evolvesFrom && !this.hookAny('allowEvolveOnto', player, target, card)) {
            return `${card.name}は${this.topCard(target).name}から進化しません`;
        }
        const blocked = this.hookAny('blockPlayPokemon', player, card) || this.hookAny('blockEvolve', player, target, card);
        if (blocked) return typeof blocked === 'string' ? blocked : '今は進化できません';
        return this.checkCanEvolveNow(player, target, card);
    }

    // 最初の自分の番と、この番に出した（進化した）ポケモンは進化できない（特性などで、できることもある）
    checkCanEvolveNow(player, target, card = null) {
        if (card && (card.canEvolveEarly?.(this, player, target) || this.hookAny('allowEarlyEvolve', player, target, card))) return null;
        if (player.turnsTaken <= 1) return '最初の自分の番は進化できません';
        if (target.enteredTurn >= this.turn) return 'この番に出したポケモンは進化できません';
        return null;
    }

    checkAttachEnergy(player, uid, targetId) {
        const inst = this.findInHand(player, uid);
        if (!inst || this.cardOf(inst).kind !== 'energy') return 'エネルギーを選んでください';
        if (this.turnState.energyAttached) return 'エネルギーはこの番にもうつけました';
        const target = this.ownPokemon(player, targetId);
        if (!target) return 'つけるポケモンを選んでください';
        if (this.hasEffect(target, 'cannotAttachFromHand')) return 'そのポケモンには手札からエネルギーをつけられません';
        const card = this.cardOf(inst);
        if (card.canAttachTo && !card.canAttachTo(this, target)) return `${card.name}はそのポケモンにつけられません`;
        const blocked = this.hookAny('blockAttachEnergy', player, target, card);
        if (blocked) return typeof blocked === 'string' ? blocked : 'そのポケモンにはエネルギーをつけられません';
        return null;
    }

    checkPlayTrainer(player, uid, targetId) {
        const inst = this.findInHand(player, uid);
        const card = inst && this.cardOf(inst);
        if (!card || card.kind !== 'trainer') return 'トレーナーズを選んでください';
        if (card.playAsPokemon && player.bench.length >= this.benchLimit(player)) return 'ベンチがいっぱいです';
        if (card.trainerType === 'item' && !card.playAsPokemon && this.hasPlayerEffect(player, 'itemLock')) return 'この番はグッズを使えません';
        if (card.trainerType === 'supporter' && this.hasPlayerEffect(player, 'supporterLock')) return 'この番はサポートを使えません';
        if (card.trainerType === 'supporter') {
            if (this.turnState.supporterPlayed) return 'サポートはこの番にもう使いました';
            if (this.turn === 1 && !card.firstTurnOk) return '先攻の最初の番はサポートを使えません';
        }
        if (card.trainerType === 'stadium') {
            if (this.turnState.stadiumPlayed && !card.ignoreStadiumLimit?.(this, player)) return 'スタジアムはこの番にもう出しました';
            if (this.stadium && this.cardOf(this.stadium.inst).name === card.name) return '同じ名前のスタジアムが出ています';
        }
        if (card.trainerType === 'tool') {
            const target = this.ownPokemon(player, targetId);
            if (!target) return 'つけるポケモンを選んでください';
            if (this.toolsOf(target).length >= this.toolLimit(target)) return 'そのポケモンはもうどうぐをつけています';
        }
        const blocked = this.hookAny('blockTrainer', player, card);
        if (blocked) return typeof blocked === 'string' ? blocked : `今は${card.name}を使えません`;
        if (card.trainerType !== 'stadium' && card.trainerType !== 'tool' && this.onlySealedRecovery(player, card.text)) return 'トラッシュのカードを手札に加えられません';
        if (!this.withSealSource({ player, kind: 'trainer', card, trainerType: card.trainerType }, () => card.canPlay(this, player))) return card.cannotPlayReason ?? `今は${card.name}を使えません`;
        return null;
    }

    // ポケモンが使う特性（from：'tool' なら、どうぐで使えるようになった特性。なければ null）
    activatedAbility(pokemon, from = null) {
        if (from !== 'tool') return this.topCard(pokemon).ability;
        const inst = this.toolsOf(pokemon).find(tool => this.cardOf(tool).grantsAbility && !this.toolSuppressed(pokemon, tool));
        const granted = inst && this.cardOf(inst).grantsAbility;
        return granted && (!granted.canHold || granted.canHold(this.topCard(pokemon))) ? granted : null;
    }

    checkAbility(player, targetId, from = null) {
        const pokemon = this.ownPokemon(player, targetId);
        const ability = pokemon && this.activatedAbility(pokemon, from);
        if (!ability || ability.type !== 'activated') return '使える特性がありません';
        if (this.abilitySuppressed(pokemon)) return 'このポケモンの特性は、今はなくなっています';
        if (ability.vstarPower && player.vstarUsed) return 'VSTARパワーは、対戦中に1回しか使えません';
        if (!ability.unlimited && this.turnState.abilitiesUsed.includes(from ? `${pokemon.id}:${from}` : pokemon.id)) return 'この特性はこの番にもう使いました';
        if (ability.oncePerTurnByName && this.turnState.abilityNamesUsed.includes(ability.name)) return `この番は、もう「${ability.name}」を使いました`;
        const blocked = this.hookAny('blockAbility', player, pokemon);
        if (blocked) return typeof blocked === 'string' ? blocked : '今は特性を使えません';
        if (from !== 'tool' && this.onlySealedRecovery(player, this.topCard(pokemon).ability.text)) return 'トラッシュのカードを手札に加えられません';
        if (ability.canUse && !this.withSealSource({ player, kind: 'ability', card: this.topCard(pokemon), pokemon }, () => ability.canUse(this, player, pokemon))) return `今は${ability.name}を使えません`;
        return null;
    }

    // 手札にあるときに使える特性（ability.type が 'hand'）
    checkHandAbility(player, uid) {
        const inst = this.findInHand(player, uid);
        const ability = inst && this.cardOf(inst).ability;
        if (!ability || ability.type !== 'hand') return '手札で使える特性がありません';
        if (ability.canUse && !ability.canUse(this, player, inst)) return `今は${ability.name}を使えません`;
        return null;
    }

    useHandAbility(player, uid) {
        const inst = this.findInHand(player, uid);
        const card = this.cardOf(inst);
        this.turnState.abilityNamesUsed.push(card.ability.name);
        this.log(`${player.name}は手札の${card.name}の特性「${card.ability.name}」を使った`);
        this.withSource({ player, kind: 'ability', card }, () => card.ability.use(this, player, inst));
    }

    checkStadium(player) {
        const card = this.stadium && this.cardOf(this.stadium.inst);
        if (!card?.use) return '使えるスタジアムがありません';
        if (this.turnState.stadiumUsed) return 'スタジアムはこの番にもう使いました';
        if (!this.withSealSource({ player, kind: 'stadium', card }, () => card.canUse(this, player))) return `今は${card.name}を使えません`;
        return null;
    }

    checkRetreat(player, targetId) {
        const active = player.active;
        if (!active) return 'バトルポケモンがいません';
        if (this.turnState.retreated) return 'にげるはこの番にもう使いました';
        const stopped = ['asleep', 'paralyzed'].find(condition => this.hasCondition(active, condition));
        if (stopped) return `${CONDITION_NAMES[stopped]}のポケモンはにげられません`;
        if (this.hasEffect(active, 'cannotRetreat') || this.hookAny('blockRetreat', player, active)) return 'このポケモンはにげられません';
        if (!player.bench.some(pokemon => pokemon.id === targetId)) return player.bench.length ? '入れ替えるベンチポケモンを選んでください' : 'ベンチにポケモンがいません';
        if (this.energyUnits(active).length < this.retreatCost(active)) return 'にげるためのエネルギーが足りません';
        return null;
    }

    // ワザを使うポケモン（from がベンチポケモンならそれ。指定がなければバトルポケモン）
    attackerOf(player, from) {
        return from === undefined || from === null ? player.active : this.inPlay(player).find(pokemon => pokemon.id === from) ?? null;
    }

    checkAttack(player, index, from) {
        const active = this.attackerOf(player, from);
        const attack = active && this.attacksOf(active)[index];
        if (!attack) return 'ワザを選んでください';
        if (active !== player.active && !attack.fromBench) return 'このワザは、ベンチからは使えません';
        if (this.turn === 1 && !attack.firstTurnOk && !this.hookAny('allowFirstTurnAttack', player, active, attack)) return '先攻の最初の番はワザを使えません';
        if (attack.vstarPower && player.vstarUsed) return 'VSTARパワーは、対戦中に1回しか使えません';
        // ねむり・マヒでもワザが使えるどうぐ（フック ignoreAttackConditions）
        const stopped = ['asleep', 'paralyzed'].find(condition => this.hasCondition(active, condition));
        if (stopped && !this.hookAny('ignoreAttackConditions', player, active)) return `${CONDITION_NAMES[stopped]}のポケモンはワザを使えません`;
        if (active.effects.some(effect => effect.kind === 'cannotAttack' && effect.untilTurn >= this.turn)) return 'このポケモンはこの番ワザを使えません';
        if (active.effects.some(effect => effect.kind === 'cannotUseAttack' && effect.attack === attack.name && effect.untilTurn >= this.turn)) return `この番は「${attack.name}」を使えません`;
        const blocked = this.hookAny('blockAttack', player, active, attack);
        if (blocked) return typeof blocked === 'string' ? blocked : 'このポケモンは今ワザを使えません';
        if (attack.canUse && !attack.canUse(this, player, active)) return `今は「${attack.name}」を使えません`;
        if (!this.canPayCost(active, this.attackCost(active, attack))) return 'エネルギーが足りません';
        return null;
    }

    checkAnswer(player, answer) {
        const prompt = this.pendingPrompt;
        if (!prompt) return '選択はありません';
        if (prompt.player.id !== player.id) return 'あなたの選択ではありません';
        if (prompt.type === 'confirm') {
            return this.followsCardRecheck && typeof answer !== 'boolean' ? 'はいかいいえで答えてください' : null;
        }
        const indices = Array.isArray(answer) ? answer : null;
        if (!indices || new Set(indices).size !== indices.length) return '選び方が正しくありません';
        const length = this.promptItems(prompt).length;
        if (indices.some(index => !Number.isInteger(index) || index < 0 || index >= length)) return '選び方が正しくありません';
        if (indices.length < prompt.min || indices.length > prompt.max) {
            return prompt.min === prompt.max ? `${prompt.min}つ選んでください` : `${prompt.min}〜${prompt.max}つ選んでください`;
        }
        if (prompt.need !== undefined && !paysExactly(prompt.units, indices, prompt.need)) {
            return `ちょうど足りる分（${prompt.need}個ぶん。1枚外すと足りなくなる選び方）を選んでください`;
        }
        return null;
    }

    // ===== 操作の実行 =====

    playBasic(player, uid) {
        const inst = this.findInHand(player, uid);
        this.removeCard(player.hand, inst);
        const pokemon = this.createPokemon(inst);
        player.bench.push(pokemon);
        this.log(`${player.name}は${this.cardName(inst)}をベンチに出した`);
        this.event('bench', { player: player.id, pokemon: pokemon.id });
        this.triggerAbility(player, pokemon, 'onBench');
        this.hookAll('onPokemonBenched', player, pokemon);
        this.hookAll('onBasicPlayedFromHand', player, pokemon);
    }

    evolve(player, uid, targetId) {
        const inst = this.findInHand(player, uid);
        this.evolveInto(player, this.ownPokemon(player, targetId), inst);
    }

    // 手札のカードをのせて進化させる（ふしぎなアメからも使う）。特殊状態とワザの効果は消える
    evolveInto(player, pokemon, inst, { fromHand = true } = {}) {
        const beforeCard = this.topCard(pokemon);
        const before = beforeCard.name;
        this.removeCard(player.hand, inst);
        pokemon.cards.push(inst);
        pokemon.enteredTurn = this.turn;
        pokemon.evolvedFrom = { name: beforeCard.name, turn: this.turn };
        this.clearConditionsOnStageChange(pokemon);
        const card = this.cardOf(inst);
        this.log(`${player.name}は${before}を${card.name}に進化させた`);
        this.event('evolve', { player: player.id, pokemon: pokemon.id });
        // 特性の「手札から出して進化させたとき」（山札などから進化させたときは使えない）
        if (fromHand) this.triggerAbility(player, pokemon, 'onEvolve');
        this.hookAll('onEvolved', player, pokemon, { fromHand });
    }

    attachEnergy(player, uid, targetId) {
        const inst = this.findInHand(player, uid);
        const target = this.ownPokemon(player, targetId);
        this.removeCard(player.hand, inst);
        target.energies.push(inst);
        this.turnState.energyAttached = true;
        this.log(`${player.name}は${this.topCard(target).name}に${this.cardName(inst)}をつけた`);
        this.event('energy', { player: player.id, pokemon: target.id, energyType: this.cardOf(inst).energyType ?? null });
        this.runAttachFromHandEffects(player, target, inst);
    }

    // 手札からつけるときにコインを投げ、ウラならトラッシュする特性（ぬるぬるルーム）。ついたままなら true
    attachSurvives(player, pokemon, inst) {
        if (!pokemon.energies.includes(inst) || !this.hookAny('attachNeedsCoin', player) || this.flipCoin(player)) return true;
        this.removeCard(pokemon.energies, inst);
        player.discard.push(inst);
        this.log(`${this.cardName(inst)}は、つけたことにならず、トラッシュされた`);
        return false;
    }

    // 特殊エネルギーの「手札からつけたとき」と、ほかのカードの「エネルギーがついたとき」
    runAttachFromHandEffects(player, pokemon, inst) {
        if (!this.attachSurvives(player, pokemon, inst)) return false;
        const card = this.cardOf(inst);
        if (card.onAttach && !(!card.basic && this.specialEnergyNullified(pokemon))) this.runNext(() => this.withSource({ player, kind: 'energy', card, pokemon }, () => card.onAttach(this, player, pokemon, inst)));
        this.runNext(() => this.hookAll('onAttachEnergy', player, pokemon, inst));
        return true;
    }

    // カードの効果で手札のエネルギーをつけたあと（版2までは、何も起きないまま）
    afterAttachFromHand(player, pokemon, inst) {
        return this.followsCardText ? this.runAttachFromHandEffects(player, pokemon, inst) : true;
    }

    playTrainer(player, uid, targetId) {
        const inst = this.findInHand(player, uid);
        const card = this.cardOf(inst);
        this.removeCard(player.hand, inst);
        // たねポケモンとして場に出せるトレーナーズ（化石）
        if (card.playAsPokemon) {
            this.playAsPokemon(player, inst);
            return;
        }
        this.log(`${player.name}は${card.name}を使った`);
        this.event('trainer', { player: player.id, card: card.id });
        switch (card.trainerType) {
            case 'tool': {
                const target = this.ownPokemon(player, targetId);
                if (!target.tool) target.tool = inst;
                else if (!target.tool2) target.tool2 = inst;
                else target.extraTools.push(inst);
                target.toolFromHandTurn = this.turn; // 「この番、手札からどうぐをつけていたなら」
                this.log(`${this.topCard(target).name}に${card.name}をつけた`);
                return;
            }
            case 'stadium':
                if (this.stadium) this.players[this.stadium.owner].discard.push(this.stadium.inst);
                this.stadium = { inst, owner: player.id };
                this.turnState.stadiumPlayed = true;
                // 最大HPが変わるスタジアムで、HPがなくなるポケモンが出ることがある
                this.runNext(() => this.checkKnockouts());
                return;
            case 'supporter':
                this.turnState.supporterPlayed = true;
                this.turnState.supporterNames.push(card.name);
                this.turnState.supporterIds.push(card.id);
                break;
        }
        // グッズとサポートは、効果を終えてからトラッシュする（afterPlay があれば、使ったカードの行き先はそれが決める）
        // 効果の途中で決着したときにカードが消えないよう、使っている途中のカードを覚えておく（endGame がトラッシュに置く）
        this.trainerInPlay = { player, inst };
        this.withSource({ player, kind: 'trainer', card, trainerType: card.trainerType, fromHand: true }, () => this.runNext(() => card.play(this, player, inst), () => {
            this.trainerInPlay = null;
            if (card.afterPlay) card.afterPlay(this, player, inst);
            else player.discard.push(inst);
        }));
    }

    useAbility(player, targetId, from = null) {
        const pokemon = this.ownPokemon(player, targetId);
        const card = this.topCard(pokemon);
        const ability = this.activatedAbility(pokemon, from);
        if (ability.vstarPower) player.vstarUsed = true;
        this.turnState.abilitiesUsed.push(from ? `${pokemon.id}:${from}` : pokemon.id);
        this.turnState.abilityNamesUsed.push(ability.name);
        this.turnState.abilityUseCount[pokemon.id] = (this.turnState.abilityUseCount[pokemon.id] ?? 0) + 1;
        this.log(`${card.name}の特性「${ability.name}」`);
        this.withSource({ player, kind: 'ability', card, pokemon }, () => ability.use(this, player, pokemon));
    }

    // トラッシュにあるカードの効果（カードか、その特性の fromDiscard。{ label, canUse(game, player, inst), use(game, player, inst) }）
    discardActionOf(inst) {
        const card = this.cardOf(inst);
        return card.fromDiscard ?? card.ability?.fromDiscard ?? null;
    }

    checkDiscardAction(player, uid) {
        const inst = player.discard.find(item => item.uid === uid);
        const action = inst && this.discardActionOf(inst);
        if (!action) return 'トラッシュから使える効果がありません';
        // このカード自身を手札に加える効果（ザクロ）が、相手の特性で止まっているとき
        const text = this.cardOf(inst).text ?? this.cardOf(inst).ability?.text ?? '';
        if (/(この「[^」]+」|このカード)を(自分の)?トラッシュから[^。]*手札に加える/.test(text) && this.hookAny('sealsToHand', player)) return 'トラッシュのカードを手札に加えられません';
        if (action.canUse && !action.canUse(this, player, inst)) return '今はその効果を使えません';
        return null;
    }

    useDiscardAction(player, uid) {
        const inst = player.discard.find(item => item.uid === uid);
        const card = this.cardOf(inst);
        this.withSource({ player, kind: card.kind === 'trainer' ? 'trainer' : 'ability', card }, () => this.discardActionOf(inst).use(this, player, inst));
    }

    useStadium(player) {
        const card = this.cardOf(this.stadium.inst);
        this.turnState.stadiumUsed = true;
        this.log(`${player.name}は${card.name}の効果を使った`);
        this.withSource({ player, kind: 'stadium', card }, () => card.use(this, player));
    }

    retreat(player, targetId) {
        const active = player.active;
        const cost = this.retreatCost(active);
        const target = player.bench.find(pokemon => pokemon.id === targetId);
        const finish = discarded => {
            // 相手の特性などで、にげるときにコインを投げ、ウラならにげられないことがある（フック retreatCoinFlip。重ならない）
            if (this.hookAny('retreatCoinFlip', player, active) && !this.flipCoin()) {
                this.turnState.retreated = true;
                this.log(`${this.topCard(active).name}はにげられなかった`);
                return;
            }
            // にげるときにトラッシュする基本エネルギーを、手札にもどすスタジアム（フック retreatEnergyToHand）
            const toHand = this.hookAny('retreatEnergyToHand', player, active);
            discarded.forEach(inst => this.moveCard(active.energies, toHand && this.cardOf(inst).basic ? player.hand : player.discard, inst));
            this.turnState.retreated = true;
            active.retreatedTurn = this.turn; // 「前の相手の番に、バトル場からにげていたなら」に使う
            this.log(`${this.topCard(active).name}はにげた`);
            this.switchActive(player, target);
        };
        if (this.rules >= 2) {
            this.payRetreat(player, active, cost, finish);
            return;
        }
        const kinds = new Set(active.energies.map(inst => inst.id));
        if (cost === 0 || cost >= active.energies.length || kinds.size <= 1) {
            // 2個ぶんになる特殊エネルギーがあれば、トラッシュする枚数は少なくてすむ
            const selected = [];
            let units = 0;
            for (const inst of active.energies) {
                if (units >= cost) break;
                selected.push(inst);
                units += this.energyUnits(active, [inst]).length;
            }
            finish(selected);
            return;
        }
        this.turnState.retreated = true; // 選択の間に、もう一度にげないようにする
        this.promptCards({
            player,
            cards: active.energies,
            min: cost,
            max: cost,
            title: `にげるためにトラッシュするエネルギーを${cost}個選ぶ`,
            purpose: 'retreat-energy',
            callback: finish
        });
    }

    // にげるエネルギーを払う。払い方（どのカードを何枚）が1通りなら自動で、2通り以上なら選ぶ
    // 払いすぎ（1枚外しても足りる選び方）はできない
    payRetreat(player, active, cost, finish) {
        const cards = [...active.energies];
        const units = cards.map(inst => this.energyUnits(active, [inst]).length);
        // 同じカードはまとめて、何枚ずつ払うかの組を数える
        const groups = [...new Set(cards.map(inst => inst.id))].map(id => cards.map((inst, index) => index).filter(index => cards[index].id === id));
        const payments = [];
        const walk = (g, chosen, total) => {
            if (total >= cost) {
                if (paysExactly(units, chosen, cost)) payments.push(chosen);
                return;
            }
            if (g >= groups.length) return;
            for (let n = 0; n <= groups[g].length; n++) walk(g + 1, [...chosen, ...groups[g].slice(0, n)], total + units[groups[g][0]] * n);
        };
        walk(0, [], 0);
        if (payments.length <= 1) {
            finish((payments[0] ?? []).map(index => cards[index]));
            return;
        }
        // CPU と時間切れの答え：むだが少なく、枚数が少なく、特殊エネルギーを残すもの
        const score = indices => indices.reduce((sum, index) => sum + units[index] * 100 + 10 + (this.cardOf(cards[index]).basic ? 0 : 1), 0);
        const best = [...payments].sort((a, b) => score(a) - score(b))[0].slice().sort((a, b) => a - b);
        const sizes = payments.map(payment => payment.length);
        this.turnState.retreated = true; // 選択の間に、もう一度にげないようにする
        this.promptCards({
            player,
            cards,
            min: Math.min(...sizes),
            max: Math.max(...sizes),
            title: `にげるためにトラッシュするエネルギーを${cost}個ぶん選ぶ`,
            purpose: 'retreat-energy',
            units,
            need: cost,
            defaultAnswer: best,
            cpuAnswer: () => best,
            callback: finish
        });
    }

    attack(player, index, from) {
        const attacker = this.attackerOf(player, from);
        const attack = this.attacksOf(attacker)[index];
        if (attack.vstarPower) player.vstarUsed = true;
        this.turnState.attacked = true;
        this.effectQueue.push(...this.attackSteps(player, attacker, attack));
        // 特性で、ワザを2回続けて使えることがある（1回目で相手のバトルポケモンがきぜつしたなら、次のバトルポケモンが出たあと）
        const ability = this.topCard(attacker).ability;
        if (ability?.attackTwice && !this.abilitySuppressed(attacker) && ability.attackTwice(this, attacker)) {
            this.effectQueue.push(() => {
                if (player.active !== attacker || !this.opponentOf(player).active) return;
                this.log(`${this.topCard(attacker).name}の特性「${ability.name}」で、もう一度ワザを使う`);
                this.runNext(...this.attackSteps(player, attacker, attack));
            });
        }
        this.queueEndOfTurn();
    }

    // ワザを1回使う手順（ワザを受けるポケモンは、使い始めたときのバトルポケモン）
    attackSteps(player, attacker, attack) {
        const opponent = this.opponentOf(player);
        const ctx = { game: this, player, opponent, attacker, defender: null, attack, damage: attack.damage, failed: false, dealt: 0 };
        const source = { player, kind: 'attack', card: this.topCard(attacker), pokemon: attacker, attack };
        const steps = [
            () => {
                ctx.defender = opponent.active;
                this.log(`${this.topCard(attacker).name}の「${attack.name}」`);
                this.event('attack', { player: player.id, attacker: attacker.id, defender: ctx.defender?.id ?? null });
                this.currentAttack = ctx; // 使っている途中のワザ（フックが、ワザを使ったポケモンを知るため）
                if (this.hasCondition(attacker, 'confused') && !this.flipCoin()) {
                    ctx.failed = true;
                    const confusion = attacker.confusionDamage ?? CONFUSION_DAMAGE;
                    attacker.damage += confusion;
                    this.log(`こんらんでワザが失敗し、${this.topCard(attacker).name}に${confusion}ダメージ`);
                    return;
                }
                // 前に使ったワザ（「前の自分の番、ほかのポケモンがワザを使っていたなら」に使う）
                player.previousAttack = player.lastAttack ?? null;
                player.lastAttack = { turn: this.turn, pokemonId: attacker.id, cardId: this.topCard(attacker).id, attack: attack.name };
                // 前の相手の番のワザの効果で、コインのウラならワザが失敗する
                if (this.hasEffect(attacker, 'attackCoinFlip') && !this.flipCoin()) {
                    ctx.failed = true;
                    this.log('ワザは失敗した');
                }
            },
            // ワザの前に、特性などが ctx を変える（ctx.ignoreEffects を立てる、など）
            () => { if (!ctx.failed) this.hookAll('beforeAttack', ctx); },
            () => {
                ctx.coinsBefore = this.coinFlips ?? 0;
                if (!ctx.failed) attack.before?.(ctx);
            },
            // ダメージの前に投げたコインは、どうぐなどで投げなおせることがある（フック allowCoinRetry。この番に1回）
            () => {
                if ((this.coinFlips ?? 0) === ctx.coinsBefore || this.turnState.coinRetried || !this.hookAny('allowCoinRetry', ctx)) return;
                this.promptConfirm({
                    player,
                    title: 'コインの結果をすべてなくし、はじめから投げなおしますか？',
                    purpose: 'coin-retry',
                    cpuAnswer: () => ctx.failed || ctx.damage < attack.damage,
                    callback: yes => {
                        if (!yes) return;
                        this.turnState.coinRetried = true;
                        this.log('コインを投げなおす');
                        ctx.damage = attack.damage;
                        ctx.failed = false;
                        attack.before?.(ctx);
                    }
                });
            },
            () => { if (!ctx.failed && ctx.damage > 0 && ctx.defender) this.dealAttackDamage(ctx, ctx.defender, ctx.damage); },
            () => { if (!ctx.failed) attack.after?.(ctx); },
            () => {
                this.resolvingAttack = true;
                this.checkKnockouts();
                this.resolvingAttack = false;
                this.currentAttack = null;
            }
        ];
        // ワザの手順は、ワザを出どころとして動かす（きぜつの確認は出どころなし）
        return steps.map((step, index) => (index === steps.length - 1 ? step : () => this.withSource(source, step)));
    }

    endTurn() {
        this.log(`${this.players[this.current].name}は番を終えた`);
        this.queueEndOfTurn();
    }

    // ===== 効果の道具（カードの効果から使う） =====

    // ワザのダメージ。与えたダメージを返す
    //   ワザを使うポケモンの側（どうぐ・効果）→ 弱点・抵抗力 → 受けるポケモンにかかっている効果、の順に計算する
    //   弱点・抵抗力はバトルポケモンにだけ計算する。テラスタルのポケモンはベンチでダメージを受けない
    //   ctx.ignoreWeakness・ignoreResistance・ignoreEffects で、それぞれ計算しない
    dealAttackDamage(ctx, target, amount) {
        const card = this.topCard(target);
        const owner = this.ownerOf(target);
        if (!owner) return 0;
        const isActive = owner.active === target;
        const attackerCard = this.topCard(ctx.attacker);
        const opposing = owner !== ctx.player;
        if (!isActive && card.tera) {
            this.log(`${card.name}はテラスタルのため、ダメージを受けない`);
            return 0;
        }
        const guarded = kind => opposing && !ctx.ignoreEffects && this.hasEffect(target, kind);
        if (guarded('preventAll') || guarded('preventDamage')
            || (guarded('preventDamageFromBasic') && attackerCard.stage === 0)
            || (guarded('preventDamageFromEx') && isPokemonEx(attackerCard))
            || (guarded('preventDamageFromAncient') && attackerCard.ancient)
            || (guarded('preventDamageFromAbility') && attackerCard.ability && !this.abilitySuppressed(ctx.attacker))
            || (opposing && this.hookAny('preventDamage', ctx, target))) {
            this.log(`${card.name}はワザのダメージを受けない`);
            return 0;
        }
        // ワザを使うポケモンの側（どうぐ・特性などのフック damageDealt と、ワザの効果）は、弱点・抵抗力より先に足す
        let damage = amount + (opposing ? this.hookSum('damageDealt', ctx, target) : 0);
        if (isActive && opposing) {
            damage += this.effectsOf(ctx.attacker, 'attackDamageModifier')
                .filter(effect => !effect.attack || effect.attack === ctx.attack?.name)
                .reduce((sum, effect) => sum + effect.amount, 0);
        }
        // benchWeakness：ベンチでも弱点・抵抗力を計算するワザ
        if (isActive || ctx.benchWeakness) {
            const attackerTypes = this.typesOf(ctx.attacker);
            const weakness = this.weaknessOf(target);
            if (weakness && attackerTypes.includes(weakness) && !ctx.ignoreWeakness && !this.hasEffect(target, 'noWeakness')) damage *= this.hookAny('weaknessMultiplier', ctx, target) ?? WEAKNESS_MULTIPLIER;
            if (card.resistance && attackerTypes.includes(card.resistance) && !ctx.ignoreResistance) damage -= RESISTANCE_REDUCTION;
        }
        if (isActive && opposing && !ctx.ignoreEffects) {
            damage -= this.effectsOf(target, 'damageReduction').reduce((sum, effect) => sum + effect.amount, 0);
            damage += this.effectsOf(target, 'damageIncrease').reduce((sum, effect) => sum + effect.amount, 0);
        }
        // 受けるポケモンの側（どうぐ・特性・スタジアムなどのフック damageTaken）は、弱点・抵抗力の後
        if (opposing) damage += this.hookSum('damageTaken', ctx, target);
        damage = Math.max(0, damage);
        // 「N」以下のワザのダメージを受けない
        if (opposing && !ctx.ignoreEffects && this.effectsOf(target, 'preventDamageUpTo').some(effect => damage <= effect.amount)) {
            this.log(`${card.name}は${damage}ダメージを受けない`);
            return 0;
        }
        // 計算し終えたダメージを見て、受けないと決める（「200以上のダメージを受けない」など）
        if (opposing && damage > 0 && this.hookAny('preventFinalDamage', ctx, target, damage)) {
            this.log(`${card.name}は${damage}ダメージを受けない`);
            return 0;
        }
        target.damage += damage;
        this.log(`${card.name}に${damage}ダメージ`);
        if (target === ctx.defender) ctx.dealt = (ctx.dealt ?? 0) + damage;
        // その番に受けたワザのダメージ（「前の相手の番に受けたダメージ」に使う）
        if (opposing && damage > 0) {
            const log = target.damageTakenLog;
            target.damageTakenLog = { turn: this.turn, amount: (log?.turn === this.turn ? log.amount : 0) + damage };
        }
        // この番に「れんげき」のワザのダメージを受けたら、きぜつする（にげきひっさつ）
        if (damage > 0 && attackerCard.strike === 'rapid' && this.effectsOf(target, 'rapidDoom').some(effect => effect.turn === this.turn)) {
            target.damage = Math.max(target.damage, this.maxHp(target));
            this.log(`${card.name}は、にげきひっさつの効果できぜつする`);
        }
        // ダメージの計算が終わった後（0でも呼ぶ。きのみのように、働いた後にトラッシュするカードのため）
        if (opposing) this.hookAll('afterAttackDamage', ctx, target, damage);
        // ダメージを受けたら、ワザを使ったポケモンにダメカンをのせる効果
        if (damage > 0 && opposing && ctx.attacker && this.ownerOf(ctx.attacker)) {
            this.effectsOf(target, 'counterOnDamaged').forEach(effect => this.putDamage(ctx.attacker, effect.amount));
        }
        if (damage > 0 && opposing) this.hookAll('onDamaged', ctx, target, damage);
        return damage;
    }

    // その効果を受けないか（いま動いている効果の出どころが相手で、フック preventEffectsFrom が「受けない」と言うなら true）
    //   effectKind：'counters'（ダメカン）・'condition'（特殊状態）・'effect'（残る効果）・'switch'（入れ替え）・'return'（手札にもどす）
    //               'tool'（どうぐ）・'energy'（エネルギー）・'devolve'（退化）・'moveCounters'（ダメカンののせ替え）・'other'
    isEffectBlocked(pokemon, effectKind = 'other') {
        const source = this.effectSource;
        if (!source || !pokemon) return false;
        if (source.kind === 'stadium' && this.stadiumIgnored(pokemon)) return true;
        const owner = this.ownerOf(pokemon);
        if (!owner || owner === source.player) return false;
        // エネルギーがどれも守られていれば、エネルギーへの効果は受けない
        if (effectKind === 'energy' && pokemon.energies.length && pokemon.energies.every(inst => this.energyKept(pokemon, inst, 'discard'))) return true;
        return Boolean(this.hookAny('preventEffectsFrom', source, pokemon, effectKind));
    }

    canAffect(pokemon, effectKind = 'other') {
        return !this.isEffectBlocked(pokemon, effectKind);
    }

    // 相手のグッズ・サポートの効果で、このエネルギーを to（'discard'・'hand'・'deck'）に動かせないか（ふてぶてしっぽ・みはりばん）
    energyKept(pokemon, inst, to) {
        const source = this.effectSource;
        if (source?.kind !== 'trainer' || !['item', 'supporter'].includes(source.trainerType) || source.player === this.ownerOf(pokemon)) return false;
        return Boolean(this.hookAny('keepsEnergy', pokemon, inst, to));
    }

    // 特性（しんげつ）で、このポケモンがスタジアムの効果を受けないか
    stadiumIgnored(pokemon) {
        // 特性がなくなっているかを調べる間は、false（守っているポケモン自身は、スタジアムで特性がなくならない）
        if (!this.stadium || !pokemon || this.checkingStadiumImmunity) return false;
        const owner = this.ownerOf(pokemon);
        if (!owner) return false;
        const inPlay = this.inPlay(owner);
        const holders = inPlay.filter(holder => this.topCard(holder).ability?.ignoresStadium);
        if (!holders.length || !inPlay.some(partner => holders.some(holder => this.topCard(holder).ability.ignoresStadium === this.topCard(partner).name))) return false;
        this.checkingStadiumImmunity = true;
        try {
            return holders.some(holder => !this.abilitySuppressed(holder));
        } finally {
            this.checkingStadiumImmunity = false;
        }
    }

    // ポケモンについているエネルギーを1枚はがす（to：'discard'・'hand'・'deck'。持ち主の場所へ）。はがせたら true
    removeEnergy(pokemon, inst, to = 'discard') {
        if (!pokemon.energies.includes(inst) || this.isEffectBlocked(pokemon, 'energy') || this.energyKept(pokemon, inst, to)) return false;
        if (to === 'hand' && this.hookAny('blockReturnToHand', pokemon)) return false;
        const owner = this.ownerOf(pokemon);
        this.removeCard(pokemon.energies, inst);
        (to === 'hand' ? owner.hand : to === 'deck' ? owner.deck : to === 'lost' ? owner.lostZone : owner.discard).push(inst);
        return true;
    }

    // from（手札・トラッシュ・山札など）のカードを、持ち主のロストゾーンに置く
    moveToLostZone(player, from, insts) {
        if (insts.length === 0) return;
        insts.forEach(inst => {
            this.removeCard(from, inst);
            player.lostZone.push(inst);
        });
        this.log(`${player.name}は${insts.map(inst => this.cardName(inst)).join('・')}をロストゾーンに置いた`);
    }

    // 山札を上から count 枚、ロストゾーンに置く（相手の効果で置くときは、millDeck と同じ止める効果を見る）
    lostFromDeck(player, count) {
        const effect = this.effectSource;
        if (effect && effect.player !== player && this.hookAny('preventMill', effect, player)) {
            this.log(`${player.name}の山札は、ロストゾーンに置かれなかった`);
            return;
        }
        this.moveToLostZone(player, player.deck, player.deck.slice(0, count));
    }

    // ダメカンをのせ替える（from から to へ amount ぶん。のせ替えを止める効果を見る）。のせ替えたダメージを返す
    moveCounters(from, to, amount) {
        if (this.hookAny('blockMoveCounters', from, to) || this.isEffectBlocked(from, 'moveCounters') || this.isEffectBlocked(to, 'moveCounters')) {
            this.log('ダメカンはのせ替えられない');
            return 0;
        }
        const moved = Math.min(amount, from.damage);
        from.damage -= moved;
        to.damage += moved;
        if (moved) this.log(`${this.topCard(from).name}のダメカン${moved / 10}個を${this.topCard(to).name}にのせ替えた`);
        return moved;
    }

    // 進化カードを上から count 枚はがして退化させる（to：'hand'・'deck'・'discard'。持ち主の場所へ）。はがしたカードを返す
    devolve(pokemon, count = 1, to = 'hand') {
        if (this.topCard(pokemon).rule === 'vunion') return []; // 4枚で1匹なので、はがせない
        if (this.isEffectBlocked(pokemon, 'devolve') || (to === 'hand' && this.hookAny('blockReturnToHand', pokemon))) return [];
        const owner = this.ownerOf(pokemon);
        const removed = [];
        while (removed.length < count && pokemon.cards.length > 1) removed.push(pokemon.cards.pop());
        if (removed.length === 0) return [];
        (to === 'hand' ? owner.hand : to === 'deck' ? owner.deck : owner.discard).push(...removed);
        if (to === 'deck') this.shuffleDeck(owner);
        this.clearConditionsOnStageChange(pokemon);
        pokemon.gained = null; // ワザで持った特性は、そのカードがはがれたらなくなる
        pokemon.enteredTurn = this.turn;
        this.log(`${removed.map(inst => this.cardName(inst)).join('と')}をはがして、${this.topCard(pokemon).name}に退化させた`);
        return removed;
    }

    // トラッシュにあるかぎり、手札に加えられず、山札にもどせないカード（カードの lockedInDiscard）
    isDiscardLocked(inst) {
        return Boolean(this.cardOf(inst).lockedInDiscard) || this.discardSealed(inst);
    }

    // いま動いている特性・トレーナーズの文が、トラッシュから手札・山札へ動かすもので、相手の特性が止めているか
    //   ねんきんコロニー（手札に加えられない）・すなでかくす（トレーナーズを、グッズ・サポートで山札にもどせない）
    discardSealed(inst) {
        const source = this.effectSource;
        if (!source || !['ability', 'trainer', 'stadium'].includes(source.kind)) return false;
        const owner = source.player;
        if (!owner.discard.includes(inst)) return false;
        const text = (source.kind === 'ability' ? source.card?.ability?.text : source.card?.text) ?? '';
        if (/トラッシュ(にある|から)[^。]*手札に/.test(text) && this.hookAny('sealsToHand', owner)) return true;
        return source.kind === 'trainer' && ['item', 'supporter'].includes(source.trainerType) && this.cardOf(inst).kind === 'trainer'
            && /トラッシュ(にある|から)[^。]*山札(の[上下])?にもど/.test(text) && Boolean(this.hookAny('sealsTrainersToDeck', owner));
    }

    // 効果がトラッシュから手札に加えることだけのカードで、相手の特性がそれを止めているか（使っても何も起きないので、使えない）
    onlySealedRecovery(player, text) {
        const effects = text.replace(/（[^）]*）/g, '').split('。').map(part => part.trim())
            .filter(part => part && !/^自分の番に1回使える$|しなければ使えない$/.test(part));
        return effects.length > 0 && effects.every(part => /^自分のトラッシュから.*手札に加える$/.test(part)) && Boolean(this.hookAny('sealsToHand', player));
    }

    // 使えるかの確かめ（canPlay・canUse）も、上の止める効果があるときは、出どころを決めて呼ぶ
    withSealSource(source, fn) {
        const sealed = this.hookAny('sealsToHand', source.player) || this.hookAny('sealsTrainersToDeck', source.player);
        return sealed ? this.withSource(source, fn) : fn();
    }

    // ワザの効果を与えられるか（相手のポケモンに「ワザの効果を受けない」がかかっていないか。特性などのフック preventEffects も見る）
    canAffectByAttack(ctx, pokemon) {
        if (this.ownerOf(pokemon) === ctx.player) return true;
        if (this.hookAny('preventEffects', ctx, pokemon)) return false;
        if (this.isEffectBlocked(pokemon, 'effect')) return false;
        if (ctx.ignoreEffects) return true;
        return !this.hasEffect(pokemon, 'preventAll');
    }

    // 弱点・抵抗力を計算しないダメージ（自分へのダメージなど）
    putDamage(pokemon, amount) {
        if (this.isEffectBlocked(pokemon, 'counters')) {
            this.log(`${this.topCard(pokemon).name}にはダメカンがのらない`);
            return;
        }
        pokemon.damage += amount;
        this.log(`${this.topCard(pokemon).name}に${amount}ダメージ`);
    }

    heal(pokemon, amount) {
        if (this.effectSource?.kind === 'stadium' && this.stadiumIgnored(pokemon)) return;
        if (this.hookAny('blockHeal', pokemon)) {
            if (pokemon.damage > 0) this.log(`${this.topCard(pokemon).name}のHPは回復しない`);
            return;
        }
        // スタジアムなどで、回復するHPが2倍になることがある（フック doubleHeal）
        const total = this.hookAny('doubleHeal', pokemon) ? amount * 2 : amount;
        const healed = Math.min(total, pokemon.damage);
        pokemon.damage -= healed;
        if (healed > 0) pokemon.healedTurn = this.turn;
        this.log(`${this.topCard(pokemon).name}のHPを${healed}回復した`);
    }

    // 特殊状態にする。ねむり・マヒ・こんらんは重ならず、新しいものに置き換わる
    addCondition(pokemon, condition) {
        if (!pokemon) return;
        if (this.isEffectBlocked(pokemon, 'condition')) {
            this.log(`${this.topCard(pokemon).name}は効果を受けない`);
            return;
        }
        if (this.hookAny('conditionImmune', pokemon, condition)) {
            this.log(`${this.topCard(pokemon).name}は${CONDITION_NAMES[condition]}にならない`);
            return;
        }
        if (condition === 'poisoned' || condition === 'burned') pokemon[condition] = true;
        else pokemon.rotation = condition;
        if (condition === 'asleep') delete pokemon.sleepCoins; // 新しいねむりは、コイン1回にもどる
        if (condition === 'confused') pokemon.confusionDamage = null; // こんらんでのせるダメージ（null なら30。効果で変わる）
        this.log(`${this.topCard(pokemon).name}は${CONDITION_NAMES[condition]}になった`);
    }

    clearConditions(pokemon) {
        pokemon.rotation = null;
        pokemon.poisoned = false;
        pokemon.poisonDamage = null;
        pokemon.confusionDamage = null;
        pokemon.burned = false;
        pokemon.effects = [];
    }

    // 「受けている特殊状態は回復する」効果（フック conditionCured）は、打ち消すだけでなく取り除く（版3から）
    cureConditions() {
        if (!this.followsCardText) return;
        this.players.forEach(player => this.inPlay(player).forEach(pokemon => {
            const cured = [pokemon.poisoned && 'poisoned', pokemon.burned && 'burned', pokemon.rotation]
                .filter(condition => condition && this.hookAny('conditionCured', pokemon, condition));
            cured.forEach(condition => {
                if (condition === 'poisoned') { pokemon.poisoned = false; pokemon.poisonDamage = null; }
                else if (condition === 'burned') pokemon.burned = false;
                else { pokemon.rotation = null; pokemon.confusionDamage = null; }
                this.log(`${this.topCard(pokemon).name}の${CONDITION_NAMES[condition]}が回復した`);
            });
        }));
    }

    // 「特殊状態を回復する」。ワザなどの効果（pokemon.effects）は残る（版4までは、効果もいっしょに消えた）
    clearSpecialConditions(pokemon) {
        const effects = pokemon.effects;
        this.clearConditions(pokemon);
        if (this.followsCardReview) pokemon.effects = effects;
    }

    // 自分のワザの、自分のポケモンへのダメージ。ベンチのテラスタルは受けない（版4までは受けた）
    putOwnAttackDamage(pokemon, amount) {
        if (this.followsCardReview && this.ownerOf(pokemon)?.active !== pokemon && this.topCard(pokemon).tera) {
            this.log(`${this.topCard(pokemon).name}はテラスタルのため、ダメージを受けない`);
            return;
        }
        this.putDamage(pokemon, amount);
    }

    // 進化・退化したときに特殊状態と効果を消す（スタジアムなどで、こんらんが回復しないことがある：フック keepConfusionOnStageChange）
    clearConditionsOnStageChange(pokemon) {
        const keep = pokemon.rotation === 'confused' && this.hookAny('keepConfusionOnStageChange', pokemon);
        const confusionDamage = pokemon.confusionDamage;
        // どくが回復しない特性（どくぶくろ）
        const poisoned = pokemon.poisoned && this.hookAny('keepsPoison', pokemon);
        const poisonDamage = pokemon.poisonDamage;
        this.clearConditions(pokemon);
        if (poisoned) {
            pokemon.poisoned = true;
            pokemon.poisonDamage = poisonDamage;
        }
        if (keep) {
            pokemon.rotation = 'confused';
            pokemon.confusionDamage = confusionDamage;
        }
    }

    // カードの効果で勝つ（「この対戦は自分の勝ちになる」）
    winByEffect(player, message) {
        this.endGame(player.id, 'effect', message);
    }

    // 特殊状態にならない効果（フック conditionImmune）がかかっているか
    conditionBlocked(pokemon, condition) {
        return Boolean(this.hookAny('conditionImmune', pokemon, condition));
    }

    // 特殊状態を受けているか（特殊状態にならない効果がかかっていれば、受けていないものとして扱う）
    hasCondition(pokemon, condition) {
        const has = condition === 'poisoned' || condition === 'burned' ? Boolean(pokemon[condition]) : pokemon.rotation === condition;
        return has && !this.conditionBlocked(pokemon, condition);
    }

    hasAnyCondition(pokemon) {
        return ['asleep', 'paralyzed', 'confused', 'poisoned', 'burned'].some(condition => this.hasCondition(pokemon, condition));
    }

    // ワザの効果を残す（untilTurn のターンの終わりまで）。extra には、どのワザか・いくつかなどを入れる
    addEffect(pokemon, kind, untilTurn, extra = {}) {
        if (!pokemon || this.isEffectBlocked(pokemon, 'effect')) return;
        pokemon.effects.push({ kind, untilTurn, ...extra });
    }

    effectsOf(pokemon, kind) {
        return pokemon ? pokemon.effects.filter(effect => effect.kind === kind && effect.untilTurn >= this.turn) : [];
    }

    hasEffect(pokemon, kind) {
        return this.effectsOf(pokemon, kind).length > 0;
    }

    // プレイヤーにかかる効果（次の相手の番、グッズを使えない、など）。extra.hooks があれば、効果の間フックとして働く
    //   hooks はあとから、CPU の先読みの写しの上でも呼ばれる。盤面は引数の g を使い、外で抱えたポケモンやプレイヤーは
    //   g.local(それ) を通して比べる・変える（そのまま使うと、写しで働かないか、本物が変わる）
    addPlayerEffect(player, kind, untilTurn, extra = {}) {
        player.effects.push({ kind, untilTurn, ...extra });
        if (kind === 'itemLock') this.log(`次の番、${player.name}はグッズを使えない`);
        if (kind === 'supporterLock') this.log(`次の番、${player.name}はサポートを使えない`);
    }

    hasPlayerEffect(player, kind) {
        return player.effects.some(effect => effect.kind === kind && effect.untilTurn >= this.turn);
    }

    // この番に、指定した名前のポケモンから進化したか
    evolvedThisTurnFrom(pokemon, name) {
        return pokemon.evolvedFrom?.turn === this.turn && pokemon.evolvedFrom.name === name;
    }

    // 基本エネルギーを1個つけ替える。タイプが混ざっていたら、選ぶ（版4までは、最初の1個）
    moveBasicEnergy(source, target) {
        const basics = source.energies.filter(energy => isBasicEnergy(this.cardOf(energy)));
        if (!basics.length || this.isEffectBlocked(source, 'energy')) return;
        const move = inst => {
            this.moveCard(source.energies, target.energies, inst);
            this.log(`${this.cardName(inst)}を${this.topCard(source).name}から${this.topCard(target).name}につけ替えた`);
        };
        if (!this.followsCardReview || new Set(basics.map(inst => this.cardOf(inst).energyType)).size === 1) {
            move(basics[0]);
            return;
        }
        // CPU は、つけ替える先のワザに必要なタイプを選ぶ
        const wanted = this.topCard(target).attacks.flatMap(attack => attack.cost);
        this.promptCards({
            player: this.ownerOf(source), cards: basics, min: 1, max: 1, title: 'つけ替える基本エネルギーを選ぶ', purpose: 'move-energy',
            cpuAnswer: () => [Math.max(0, basics.findIndex(inst => wanted.includes(this.cardOf(inst).energyType)))],
            callback: ([inst]) => move(inst)
        });
    }

    // insts を targets に1枚ずつつける（from は取り出す場所。なければ null）。つけ終わったら then
    //   足りないときは、つける先を選ぶ（版4までは、targets の前から）
    attachOneEach(player, insts, targets, from, then = () => {}) {
        const attach = (pokemon, inst) => {
            if (from) this.removeCard(from, inst);
            this.attachFromOutside(pokemon, inst);
        };
        if (!this.followsCardReview || insts.length >= targets.length) {
            targets.slice(0, insts.length).forEach((pokemon, index) => attach(pokemon, insts[index]));
            then();
            return;
        }
        const used = new Set();
        this.runNext(...insts.map(inst => () => {
            const rest = targets.filter(pokemon => !used.has(pokemon));
            const give = pokemon => {
                used.add(pokemon);
                attach(pokemon, inst);
            };
            this.promptPokemon({ player, pokemon: rest, min: 1, max: 1, title: 'エネルギーをつけるポケモンを選ぶ', purpose: 'attach-energy-target', energy: inst, callback: ([pokemon]) => give(pokemon) });
        }), then);
    }

    // カードの効果で自分の番を終える（ミアレシティ）。効果の手順が終わってから、番の終わりの処理に進む
    endTurnByEffect(player) {
        this.log(`${player.name}の番は終わった`);
        this.queueEndOfTurn();
    }

    // きぜつしたときに相手が取るサイドの枚数
    prizeValue(card) {
        if (card.rule === 'mega') return 3;
        if (card.rule === 'vmax' || card.rule === 'vunion') return 3;
        if (card.noPrize) return 0; // きぜつしてもサイドをとられない（カビゴンドール）
        if (card.rule === 'ex' || card.rule === 'v' || card.rule === 'vstar') return 2;
        return 1;
    }

    // ポケモンについているエネルギーをトラッシュする（type を指定すればそのタイプだけ）
    discardEnergyFrom(pokemon, count, type) {
        if (this.isEffectBlocked(pokemon, 'energy')) return;
        const owner = this.ownerOf(pokemon);
        const targets = (type ? this.energiesOfType(pokemon, type) : pokemon.energies).slice(0, count);
        targets.forEach(inst => this.moveCard(pokemon.energies, owner.discard, inst));
        if (targets.length) this.log(`${this.topCard(pokemon).name}のエネルギーを${targets.length}個トラッシュした`);
    }

    // バトルポケモンとベンチポケモンを入れ替える。ベンチに下がったポケモンの特殊状態は消える
    switchActive(player, benchPokemon) {
        const old = player.active;
        // 相手の効果で入れ替えるとき、入れ替わるポケモンが効果を受けないなら、入れ替えない
        if (this.isEffectBlocked(benchPokemon, 'switch') || (old && this.isEffectBlocked(old, 'switch'))) {
            this.log('効果を受けないポケモンがいるので、入れ替えなかった');
            return;
        }
        this.removeCard(player.bench, benchPokemon);
        if (old) {
            this.clearConditions(old);
            player.bench.push(old);
        }
        player.active = benchPokemon;
        benchPokemon.movedToActiveTurn = this.turn;
        this.log(`${player.name}のバトル場に${this.topCard(benchPokemon).name}が出た`);
        this.event('switch', { player: player.id, pokemon: benchPokemon.id });
        if (this.phase === 'main' && player.id === this.current) {
            this.triggerAbility(player, benchPokemon, 'onActive');
            if (old) this.triggerAbility(player, old, 'onToBench');
        }
        // 入れ替えを知らせる（バトル場からベンチにもどったポケモンと、バトル場に出たポケモン）
        if (old) this.hookAll('onSwitchOut', player, old);
        this.hookAll('onPokemonToActive', player, benchPokemon);
    }

    // optional なら、入れ替えなくてもよい（何も選ばなければ入れ替えない）
    promptSwitchOwnActive(player, purpose, { optional = false } = {}) {
        if (player.bench.length === 0) return;
        this.promptPokemon({
            player,
            pokemon: player.bench,
            min: optional ? 0 : 1,
            max: 1,
            title: optional ? '入れ替えるベンチポケモンを選ぶ（入れ替えないなら選ばない）' : 'バトル場に出すベンチポケモンを選ぶ',
            purpose,
            callback: ([target]) => { if (target) this.switchActive(player, target); }
        });
    }

    // エネルギーを1個つけ替える
    moveEnergy(source, target, inst) {
        if (!inst || !source.energies.includes(inst) || this.isEffectBlocked(source, 'energy')) return;
        this.moveCard(source.energies, target.energies, inst);
        this.log(`${this.cardName(inst)}を${this.topCard(source).name}から${this.topCard(target).name}につけ替えた`);
    }

    // 手札以外（山札・トラッシュ）からエネルギーをつける
    attachFromOutside(pokemon, inst) {
        pokemon.energies.push(inst);
        this.log(`${this.topCard(pokemon).name}に${this.cardName(inst)}をつけた`);
    }

    // 手札以外（山札など）のカードで進化させる
    evolveFromOutside(player, pokemon, inst) {
        player.hand.push(inst);
        this.evolveInto(player, pokemon, inst, { fromHand: false });
    }

    // ポケモンと、ついているすべてのカードを手札にもどす（バトル場が空いたら、きぜつの確認でベンチから出す）
    returnToHand(player, pokemon) {
        if (!this.inPlay(player).includes(pokemon)) return;
        if (this.hookAny('blockReturnToHand', pokemon) || this.isEffectBlocked(pokemon, 'return')) {
            this.log(`${this.topCard(pokemon).name}は手札にもどらない`);
            return;
        }
        if (player.active === pokemon) player.active = null;
        else this.removeCard(player.bench, pokemon);
        this.resetForms(pokemon.cards);
        player.hand.push(...pokemon.cards, ...pokemon.energies, ...this.toolsOf(pokemon));
        this.log(`${player.name}は${this.topCard(pokemon).name}と、ついているカードを手札にもどした`);
    }

    // 山札を上から count 枚トラッシュする
    millDeck(player, count) {
        // 相手の効果で山札をトラッシュされないとき（フック preventMill。パトロールキャップ）
        const effect = this.effectSource;
        if (effect && effect.player !== player && this.hookAny('preventMill', effect, player)) {
            this.log(`${player.name}の山札は、トラッシュされなかった`);
            return;
        }
        const milled = player.deck.splice(0, count);
        player.discard.push(...milled);
        if (milled.length) this.log(`${player.name}は山札を上から${milled.length}枚トラッシュした（${milled.map(inst => this.cardName(inst)).join('・')}）`);
        // 相手の番に、相手の効果で山札からトラッシュされたときに働く特性（カードの ability.onMilled）
        if (player.id !== this.current) {
            milled.forEach(inst => {
                const ability = this.cardOf(inst).ability;
                if (ability?.onMilled) this.runNext(() => this.withSource({ player, kind: 'ability', card: this.cardOf(inst) }, () => ability.onMilled(this, player, inst)));
            });
        }
    }

    // 手札からオモテを見ないで選ぶ（乱数はシード付きなので、記録から再現できる）
    discardRandomFromHand(player, count) {
        const discarded = [];
        for (let i = 0; i < count && player.hand.length > 0; i++) {
            const inst = player.hand[Math.floor(this.random() * player.hand.length)];
            this.moveCard(player.hand, player.discard, inst);
            discarded.push(inst);
        }
        if (discarded.length) this.log(`${player.name}の手札の${discarded.map(inst => this.cardName(inst)).join('と')}がトラッシュされた`);
    }

    // 手札を相手に見せる（見せた相手にだけログを出す）
    revealHand(owner, viewer) {
        this.log(`${owner.name}の手札を見た`);
        this.log(`${owner.name}の手札：${owner.hand.map(inst => this.cardName(inst)).join('・') || 'なし'}`, { to: viewer.id });
    }

    // ポケモンのどうぐをトラッシュする（inst を渡さなければ1枚目。2枚目がついていれば、1枚目の場所に移る）
    discardTool(pokemon, inst = pokemon.tool) {
        if (!inst || this.isEffectBlocked(pokemon, 'tool')) return;
        if (!this.toolsOf(pokemon).includes(inst)) return;
        const owner = this.ownerOf(pokemon);
        const name = this.cardName(inst);
        owner.discard.push(inst);
        this.setTools(pokemon, this.toolsOf(pokemon).filter(tool => tool !== inst));
        this.log(`${this.topCard(pokemon).name}の${name}をトラッシュした`);
    }

    discardStadium() {
        if (!this.stadium) return;
        const { inst, owner } = this.stadium;
        this.players[owner].discard.push(inst);
        this.stadium = null;
        this.log(`${this.cardName(inst)}をトラッシュした`);
    }

    // 山札から条件に合うカードを max 枚まで選ぶ。選んだら onSelected（山札から取り除いた後）、最後に山札を切る
    // extra は、選択にそのまま残す（CPU への手がかりなど）
    searchDeck({ player, filter, max, title, purpose, onSelected, ...extra }) {
        const candidates = player.deck.filter(inst => filter(this.cardOf(inst)));
        // 山札の中身は、探す本人には見える（選択の画面で「山札をすべて見る」に使う）
        const deck = [...player.deck];
        if (candidates.length === 0 || max <= 0) {
            this.log(`${player.name}は山札を見たが、選べるカードはなかった`);
            // 選べなくても、山札を確かめられるように選択を出す。0枚でも onSelected は呼ぶ（2回つなぐ検索で、1回めに取り出したカードを置く処理が、ここで止まらないように）
            this.promptCards({
                player,
                cards: [],
                min: 0,
                max: 0,
                title: `${title}（選べるカードはない）`,
                purpose,
                deck,
                callback: () => this.runNext(() => onSelected([]), () => this.shuffleDeck(player))
            });
            return;
        }
        this.promptCards({
            ...extra,
            player,
            cards: candidates,
            min: 0,
            max: Math.min(max, candidates.length),
            title,
            purpose,
            deck,
            callback: selected => {
                selected.forEach(inst => this.removeCard(player.deck, inst));
                this.runNext(() => onSelected(selected), () => this.shuffleDeck(player));
            }
        });
    }

    benchFromDeck(player, filter, max, purpose) {
        this.searchDeck({
            player,
            filter,
            max: Math.min(max, this.benchLimit(player) - player.bench.length),
            title: 'ベンチに出すポケモンを選ぶ',
            purpose,
            onSelected: selected => selected.forEach(inst => {
                const pokemon = this.createPokemon(inst);
                player.bench.push(pokemon);
                this.log(`${player.name}は${this.cardName(inst)}をベンチに出した`);
                this.hookAll('onPokemonBenched', player, pokemon);
            })
        });
    }

    addToHand(player, insts, { reveal = false } = {}) {
        player.hand.push(...insts);
        if (insts.length === 0) return;
        const names = insts.map(inst => this.cardName(inst)).join('と');
        if (reveal) this.log(`${player.name}は${names}を手札に加えた`);
        else {
            this.log(`${player.name}はカードを${insts.length}枚手札に加えた`);
            this.log(`${names}を手札に加えた`, { to: player.id });
        }
    }

    // エネルギーを1枚ずつ、条件に合う自分のポケモンにつける（つけ先が1匹だけなら自動）
    attachAnyWay(player, energies, filter, purpose, { fromHand = false } = {}) {
        const steps = energies.map(inst => () => {
            const targets = this.inPlay(player).filter(filter);
            if (targets.length === 0) {
                player.discard.push(inst);
                return;
            }
            const attach = target => {
                target.energies.push(inst);
                this.log(`${this.topCard(target).name}に${this.cardName(inst)}をつけた`);
                if (fromHand) this.afterAttachFromHand(player, target, inst);
            };
            if (targets.length === 1) {
                attach(targets[0]);
                return;
            }
            this.promptPokemon({
                player,
                pokemon: targets,
                min: 1,
                max: 1,
                title: `${this.cardName(inst)}をつけるポケモンを選ぶ`,
                purpose,
                energy: inst, // CPU がつけ先を選ぶため
                callback: ([target]) => attach(target)
            });
        });
        this.runNext(...steps);
    }

    // ふしぎなアメで進化できる組（手札の2進化ポケモンと、場のたねポケモン）
    rareCandyPairs(player) {
        const pairs = [];
        player.hand.forEach(inst => {
            const card = this.cardOf(inst);
            if (card.kind !== 'pokemon' || card.stage !== 2) return;
            const base = baseOfStage1(card.evolvesFrom);
            if (!base || this.hookAny('blockPlayPokemon', player, card)) return;
            this.inPlay(player).forEach(pokemon => {
                const top = this.topCard(pokemon);
                if (top.stage !== 0 || top.name !== base) return;
                if (this.hookAny('blockEvolve', player, pokemon, card)) return;
                if (this.checkCanEvolveNow(player, pokemon)) return;
                pairs.push({ inst, pokemon });
            });
        });
        return pairs;
    }

    discardHand(player) {
        const discarded = player.hand;
        const count = discarded.length;
        player.discard.push(...discarded);
        player.hand = [];
        this.log(`${player.name}は手札を${count}枚トラッシュした`);
        discarded.forEach(inst => this.afterDiscardedFromHand(player, inst));
    }

    // 相手の番に、相手のワザ・特性・グッズ・サポートの効果で、手札からトラッシュされたときの特性（ability.onHandDiscarded）
    afterDiscardedFromHand(player, inst) {
        const source = this.effectSource;
        const card = this.cardOf(inst);
        if (!card.ability?.onHandDiscarded || !source || source.player === player || source.player.id !== this.current) return;
        if (!['attack', 'ability', 'trainer'].includes(source.kind) || (source.kind === 'trainer' && !['item', 'supporter'].includes(source.trainerType))) return;
        this.runNext(() => this.withSource({ player, kind: 'ability', card }, () => card.ability.onHandDiscarded(this, player, inst)));
    }

    putHandOnDeckBottom(player) {
        const hand = shuffle(player.hand, this.random);
        player.deck.push(...hand);
        player.hand = [];
        this.log(`${player.name}は手札${hand.length}枚を山札の下にもどした`);
    }

    shuffleHandIntoDeck(player) {
        const count = player.hand.length;
        player.deck.push(...player.hand);
        player.hand = [];
        this.shuffleDeck(player);
        this.log(`${player.name}は手札${count}枚を山札にもどして切った`);
    }

    shuffleDeck(player) {
        shuffle(player.deck, this.random);
    }

    draw(player, count, { silent = false } = {}) {
        const drawn = player.deck.splice(0, count);
        player.hand.push(...drawn);
        if (!silent && drawn.length > 0) {
            this.log(`${player.name}はカードを${drawn.length}枚引いた`);
            this.log(`${drawn.map(inst => this.cardName(inst)).join('・')}を引いた`, { to: player.id });
            this.event('draw', { player: player.id, count: drawn.length });
        }
        return drawn.length;
    }

    // thrower は投げる人（既定は手番の人。ポケモンチェックは null）。「投げるコインはすべてウラ」の効果は、本人の番に投げるコインだけ
    flipCoin(thrower = this.players[this.current]) {
        this.coinFlips = (this.coinFlips ?? 0) + 1; // 投げた回数（コインを投げなおす効果のため）
        const tails = thrower?.id === this.current && thrower.effects.some(effect => effect.kind === 'coinsTails' && effect.untilTurn === this.turn);
        const heads = this.random() < 0.5 && !tails;
        this.log(`コイン：${heads ? 'オモテ' : 'ウラ'}`);
        this.event('coin', { heads });
        return heads;
    }

    // ===== いるだけで働く効果（特性・ポケモンのどうぐ・特殊エネルギー・スタジアム） =====
    // カードの定義の hooks（特性は ability.hooks）に、フックの名前で関数を書く。関数は (game, source, ...args) で呼ぶ
    //   source：{ kind: 'ability' | 'tool' | 'energy' | 'stadium', player（持ち主）, pokemon（特性・どうぐ・エネルギーのついたポケモン。スタジアムは null）, card, inst }
    // フックの名前と使い方は cards/HOOKS.md にまとめてある

    //   name を渡すと、そのフックを持つものだけを並べる（持たないカードの、打ち消しの判定を省く）
    //   CPU の先読みで何度も呼ぶので、途中の配列や関数は作らない
    //   liveHooks：CPU の先読みの写しだけが持つ、対戦にあるカードの効果の名前。そこにない名前は、カードを見て回らない
    passiveSources({ abilities = true, name = null } = {}) {
        const sources = [];
        const onCards = name === null || this.hasCardHook(name);
        if (onCards) {
            for (const player of this.players) {
                if (player.active) this.addPassiveSources(sources, player, player.active, abilities, name);
                for (const pokemon of player.bench) if (pokemon) this.addPassiveSources(sources, player, pokemon, abilities, name);
            }
        }
        if (onCards && this.stadium) {
            const card = this.cardOf(this.stadium.inst);
            if (card.hooks && (name === null || card.hooks[name])) sources.push({ kind: 'stadium', hooks: card.hooks, player: this.players[this.stadium.owner], pokemon: null, card, inst: this.stadium.inst });
        }
        // プレイヤーにかかる効果（サポートの「この番」「次の相手の番」など）にも、フックを持たせられる
        for (const player of this.players) {
            for (const effect of player.effects) {
                if (effect.hooks && (name === null || effect.hooks[name]) && effect.untilTurn >= this.turn) sources.push({ kind: 'effect', hooks: effect.hooks, player, pokemon: null, card: null, inst: null, effect });
            }
        }
        return sources;
    }

    hasCardHook(name) {
        return this.liveHooks === undefined || this.liveHooks.has(name);
    }

    // そのポケモンの特性・どうぐ・エネルギーを、順に並べる
    addPassiveSources(sources, player, pokemon, abilities, name) {
        const info = hookInfoOf(pokemon.cards[pokemon.cards.length - 1]);
        const top = info.card;
        if (abilities) {
            const own = info.ability;
            if (own && (name === null || own[name]) && !this.abilitySuppressed(pokemon)) {
                sources.push({ kind: 'ability', hooks: own, player, pokemon, card: top, inst: pokemon.cards[pokemon.cards.length - 1] });
            }
            // ワザで、場をはなれるまで持つことになった特性（エンシェントスター・スターサイファー）
            const gained = pokemon.gained ? top.attacks.find(attack => attack.name === pokemon.gained.attack).grants.hooks : null;
            if (gained && (name === null || gained[name]) && !this.abilitySuppressed(pokemon)) {
                sources.push({ kind: 'ability', hooks: gained, player, pokemon, card: top, inst: pokemon.cards[pokemon.cards.length - 1] });
            }
        }
        // ポケモンのどうぐ（特性で2枚以上つけられることがある）
        if (pokemon.tool || pokemon.tool2 || pokemon.extraTools?.length) {
            for (const inst of this.toolsOf(pokemon)) {
                const card = this.cardOf(inst);
                if (card.hooks && (name === null || card.hooks[name]) && !this.toolSuppressed(pokemon, inst)) sources.push({ kind: 'tool', hooks: card.hooks, player, pokemon, card, inst });
            }
        }
        for (const inst of pokemon.energies) {
            const { card, hooks } = hookInfoOf(inst);
            if (hooks && (name === null || hooks[name]) && !(!card.basic && this.specialEnergyNullified(pokemon))) sources.push({ kind: 'energy', hooks, player, pokemon, card, inst });
        }
    }

    // スタジアムのフックが、スタジアムの効果を受けないポケモンに働くものか（ワザのダメージを足すのは、使うポケモン）
    stadiumSkips(source, name, args) {
        if (source.kind !== 'stadium') return false;
        return this.stadiumIgnored(name === 'damageDealt' ? args[0].attacker : args.find(arg => arg?.cards && arg?.energies));
    }

    // 数を足し合わせるフック（最大HP・にげるためのエネルギー・ダメージの増減など）
    hookSum(name, ...args) {
        // 先にスタジアムの対象かをすべて調べてから、足す
        const sources = this.passiveSources({ name }).filter(source => !this.stadiumSkips(source, name, args));
        let sum = 0;
        for (const source of sources) sum += source.hooks[name]?.(this, source, ...args) ?? 0;
        return sum;
    }

    // どれか1つでも値を返せば、その値（止める理由の文字列・true など）
    hookAny(name, ...args) {
        for (const source of this.passiveSources({ name })) {
            if (this.stadiumSkips(source, name, args)) continue;
            const result = source.hooks[name]?.(this, source, ...args);
            if (result) return result;
        }
        return null;
    }

    // 起きたことを知らせるフック（ダメージを受けた・きぜつした・番の終わり など）
    hookAll(name, ...args) {
        // 起きたことに応じて働く効果は、そのカード（特性・どうぐ・エネルギー・スタジアム・プレイヤーにかかる効果）を出どころとして動かす
        this.passiveSources({ name }).forEach(source => {
            if (this.stadiumSkips(source, name, args)) return;
            this.withSource({ player: source.player, kind: source.kind, card: source.card, pokemon: source.pokemon }, () => source.hooks[name](this, source, ...args));
        });
    }

    // ベンチに出せるポケモンの数（スタジアムなどのフック benchLimit で増えることがある。重ならない）
    benchLimit(player) {
        // ベンチの数を変更する効果が重なったら、少ない数が優先される
        const limits = this.passiveSources({ name: 'benchLimit' }).map(source => source.hooks.benchLimit?.(this, source, player)).filter(Boolean);
        return limits.length > 0 ? Math.min(...limits) : BENCH_SIZE;
    }

    // カードの効果から使うベンチの数（手番のプレイヤーのもの）
    get benchSize() {
        return this.benchLimit(this.players[this.current] ?? this.players[0]);
    }

    // そのポケモンにつけられるポケモンのどうぐの数（フック allowSecondTool なら2、toolLimit ならその数）
    toolLimit(pokemon) {
        const limits = this.passiveSources({ name: 'toolLimit' }).map(source => source.hooks.toolLimit?.(this, source, pokemon) ?? 0);
        return Math.max(1, this.hookAny('allowSecondTool', pokemon) ? 2 : 1, ...limits);
    }

    canHoldSecondTool(pokemon) {
        return this.toolLimit(pokemon) >= 2;
    }

    // ポケモンについているどうぐ（すべて）
    toolsOf(pokemon) {
        const tools = [];
        if (pokemon.tool) tools.push(pokemon.tool);
        if (pokemon.tool2) tools.push(pokemon.tool2);
        if (pokemon.extraTools) for (const inst of pokemon.extraTools) if (inst) tools.push(inst);
        return tools;
    }

    setTools(pokemon, tools) {
        pokemon.tool = tools[0] ?? null;
        pokemon.tool2 = tools[1] ?? null;
        pokemon.extraTools = tools.slice(2);
    }

    // 場の決まりを確かめなおす（ベンチが多すぎる・2枚目のどうぐをつけられなくなった）。きぜつの確認のたびに呼ぶ
    enforceStateChecks() {
        // つけられないポケモンについているエネルギー（ロケット団のポケモン以外のロケット団エネルギーなど）は、トラッシュする
        this.players.forEach(player => this.inPlay(player).forEach(pokemon => {
            for (const inst of pokemon.energies.filter(inst => this.misplacedEnergy(pokemon, inst))) {
                if (this.removeEnergy(pokemon, inst, 'discard')) this.log(`${this.topCard(pokemon).name}の${this.cardName(inst)}をトラッシュした`);
            }
        }));
        const choices = [];
        this.players.forEach(player => this.inPlay(player).forEach(pokemon => {
            if (!this.hasExtraTools(pokemon)) return;
            const keep = kept => {
                const tools = this.toolsOf(pokemon);
                tools.filter(inst => !kept.includes(inst)).forEach(inst => {
                    player.discard.push(inst);
                    this.log(`${this.topCard(pokemon).name}の${this.cardName(inst)}をトラッシュした`);
                });
                this.setTools(pokemon, tools.filter(inst => kept.includes(inst)));
            };
            const tools = this.toolsOf(pokemon);
            const limit = this.toolLimit(pokemon);
            // 版5から：残すどうぐは、持ち主が選ぶ（版4までは、先についていたもの）
            if (!this.followsCardReview || new Set(tools.map(inst => this.cardName(inst))).size === 1) {
                keep(tools.slice(0, limit));
                return;
            }
            choices.push(() => {
                if (!this.inPlay(player).includes(pokemon) || !this.hasExtraTools(pokemon)) return;
                this.promptCards({
                    player, cards: this.toolsOf(pokemon), min: this.toolLimit(pokemon), max: this.toolLimit(pokemon),
                    title: `${this.topCard(pokemon).name}に残すどうぐを選ぶ`, purpose: 'keep-tool',
                    cpuAnswer: (g, prompt) => Array.from({ length: prompt.max }, (_, index) => index),
                    callback: keep
                });
            });
        }));
        // ベンチが多すぎるなら、持ち主がトラッシュするポケモンを選ぶ（スタジアムの持ち主から）
        const order = this.stadium ? [this.stadium.owner, 1 - this.stadium.owner] : [this.current, 1 - this.current];
        const steps = order.map(id => this.players[id]).filter(player => player.bench.length > this.benchLimit(player)).map(player => () => {
            const excess = player.bench.length - this.benchLimit(player);
            if (excess <= 0) return;
            this.promptPokemon({
                player,
                pokemon: player.bench,
                min: excess,
                max: excess,
                title: `ベンチが多すぎます。トラッシュするポケモンを${excess}匹選ぶ`,
                purpose: 'bench-overflow',
                cpuAnswer: g => player.bench.map((pokemon, index) => ({ index, hp: g.maxHp(pokemon) - pokemon.damage }))
                    .sort((a, b) => a.hp - b.hp).slice(0, excess).map(entry => entry.index).sort((a, b) => a - b),
                callback: selected => selected.forEach(pokemon => {
                    this.removeFromPlay(player, pokemon);
                    this.log(`${player.name}は${this.topCard(pokemon).name}をトラッシュした`);
                })
            });
        });
        this.runNext(...choices, ...steps);
    }

    // つけられる数より多く、どうぐがついている
    hasExtraTools(pokemon) {
        const count = this.toolsOf(pokemon).length;
        return count > 1 && count > this.toolLimit(pokemon);
    }

    // 配列を集めるフック（ポケモンのタイプを増やす、など）
    hookCollect(name, ...args) {
        return this.passiveSources({ name }).flatMap(source => source.hooks[name]?.(this, source, ...args) ?? []);
    }

    // ポケモンが使えるワザ（カードのワザのあとに、どうぐ・特性などのフック extraAttacks が足すワザが続く。番号は操作の index）
    attacksOf(pokemon) {
        return [...this.topCard(pokemon).attacks, ...this.hookCollect('extraAttacks', pokemon)];
    }

    // ポケモンのタイプ（フック extraTypes で増えることがある）
    typesOf(pokemon) {
        const type = this.topCard(pokemon).type;
        return [...new Set([type, ...this.hookCollect('extraTypes', pokemon)])];
    }

    // 弱点のタイプ（フック weaknessOverride で変わることがある。'none' ならなし）
    weaknessOf(pokemon) {
        const override = this.hookAny('weaknessOverride', pokemon);
        if (override === 'none') return null;
        // ワザの効果で、弱点のタイプが変わっていることがある（きょうふをきざむ）
        return override ?? this.effectsOf(pokemon, 'weaknessIs').at(-1)?.type ?? this.topCard(pokemon).weakness;
    }

    // 特性がなくなっているか（ポケモンについている効果か、ほかのカードの効果で）
    // 特性がほかのポケモンの特性をなくすとき、その特性自身が、特性以外の効果でなくなっていれば働かない（なくし合いでループしないように）
    abilitySuppressed(pokemon) {
        if (this.baseAbilitySuppressed(pokemon)) return true;
        if (this.checkingAbilitySuppression || !this.hasCardHook('suppressAbility')) return false;
        this.checkingAbilitySuppression = true;
        try {
            return this.players.some(player => this.inPlay(player).some(holder => {
                if (holder === pokemon) return false;
                const ability = holder.gained
                    ? this.topCard(holder).attacks.find(attack => attack.name === holder.gained.attack)?.grants
                    : this.topCard(holder).ability;
                if (!ability?.hooks?.suppressAbility || this.baseAbilitySuppressed(holder)) return false;
                const source = { kind: 'ability', hooks: ability.hooks, player, pokemon: holder, card: this.topCard(holder), inst: holder.cards[holder.cards.length - 1] };
                return Boolean(ability.hooks.suppressAbility(this, source, pokemon));
            }));
        } finally {
            this.checkingAbilitySuppression = false;
        }
    }

    baseAbilitySuppressed(pokemon) {
        if (this.hasEffect(pokemon, 'abilityLock')) return true;
        // 効果の一覧（passiveSources）は作らず、フック suppressAbility を持つカードだけを見る（CPU の先読みで、何度も調べるため）
        const suppresses = (hooks, source) => Boolean(hooks.suppressAbility(this, source, pokemon));
        const onCards = this.hasCardHook('suppressAbility');
        for (const player of this.players) {
            for (const holder of onCards ? this.inPlay(player) : []) {
                for (const inst of this.toolsOf(holder)) {
                    const card = this.cardOf(inst);
                    if (card.hooks?.suppressAbility && !this.toolSuppressed(holder, inst) && suppresses(card.hooks, { kind: 'tool', hooks: card.hooks, player, pokemon: holder, card, inst })) return true;
                }
                for (const inst of holder.energies) {
                    const card = this.cardOf(inst);
                    if (card.hooks?.suppressAbility && !(!card.basic && this.specialEnergyNullified(holder)) && suppresses(card.hooks, { kind: 'energy', hooks: card.hooks, player, pokemon: holder, card, inst })) return true;
                }
            }
            for (const effect of player.effects) {
                if (effect.hooks?.suppressAbility && effect.untilTurn >= this.turn && suppresses(effect.hooks, { kind: 'effect', hooks: effect.hooks, player, pokemon: null, card: null, inst: null, effect })) return true;
            }
        }
        if (!this.stadium || this.checkingStadiumImmunity || this.stadiumIgnored(pokemon)) return false;
        const card = this.cardOf(this.stadium.inst);
        return Boolean(card.hooks?.suppressAbility) && suppresses(card.hooks, { kind: 'stadium', hooks: card.hooks, player: this.players[this.stadium.owner], pokemon: null, card, inst: this.stadium.inst });
    }

    // 特殊エネルギーの効果がなくなっているか（スタジアムのカードの nullifiesSpecialEnergy。シンオウ神殿）
    specialEnergyNullified(pokemon = null) {
        return Boolean(this.stadium) && Boolean(this.cardOf(this.stadium.inst).nullifiesSpecialEnergy) && !this.stadiumIgnored(pokemon);
    }

    // どうぐの効果がなくなっているか（スタジアム：フック suppressTool / どうぐ：カードの jamsOpposingTools「ツールジャマー」）
    //   inst：効果を調べるどうぐ（ツールジャマー自身の効果はなくならない）
    toolSuppressed(pokemon, inst = null) {
        if (this.stadiumSuppressesTool(pokemon)) return true;
        const owner = this.ownerOf(pokemon);
        const opponent = owner && this.opponentOf(owner);
        if (!opponent?.active || owner.active !== pokemon || (inst && this.cardOf(inst).jamsOpposingTools)) return false;
        return this.toolsOf(opponent.active).some(tool => this.cardOf(tool).jamsOpposingTools && !this.stadiumSuppressesTool(opponent.active));
    }

    stadiumSuppressesTool(pokemon) {
        if (!this.stadium || this.stadiumIgnored(pokemon)) return false;
        const card = this.cardOf(this.stadium.inst);
        return Boolean(card.hooks?.suppressTool?.(this, { kind: 'stadium', player: this.players[this.stadium.owner], pokemon: null, card, inst: this.stadium.inst }, pokemon));
    }

    // ワザを使うためのエネルギー（特性・どうぐなどで変わることがある）
    attackCost(pokemon, attack) {
        // ワザ自身が、そのときの状況でコストを変えることがある（attack.costFor）
        let cost = [...(attack.costFor?.(this, pokemon) ?? attack.cost)];
        for (const source of this.passiveSources({ name: 'attackCost' })) {
            const changed = source.hooks.attackCost?.(this, source, pokemon, attack, cost);
            if (changed) cost = changed;
        }
        // 前の相手の番のワザの効果で、ワザを使うための[C]が増える（すっぱいだえき）
        const extra = this.effectsOf(pokemon, 'attackCostUp').reduce((sum, effect) => sum + effect.amount, 0);
        return extra ? [...cost, ...Array(extra).fill('colorless')] : cost;
    }

    // ポケモンについているエネルギーが出すエネルギー（1個ずつの配列。'any' はどのタイプにもなる）
    energyUnits(pokemon, energies = pokemon.energies) {
        return energies.flatMap(inst => {
            const card = this.cardOf(inst);
            // 特性などで、基本エネルギーが2個ぶんになることがある（フック basicEnergyProvides。重ならない）
            if (card.basic) return this.hookAny('basicEnergyProvides', pokemon, inst, card) ?? [card.energyType];
            return card.provides && !this.specialEnergyNullified(pokemon) ? card.provides(this, pokemon, inst) : ['colorless'];
        });
    }

    // ついているエネルギーの個数（版4までは札の枚数。版5からは、1枚で2個ぶんの札を2と数える）
    energyTotal(pokemon) {
        if (!pokemon) return 0;
        return this.followsCardReview ? this.energyUnits(pokemon).length : pokemon.energies.length;
    }

    // energies のうち、ついているポケモンで type のエネルギーとしてはたらくもの（版2までは、そのタイプの基本エネルギーだけ）
    energiesOfType(pokemon, type, energies = pokemon.energies) {
        if (!this.followsCardText) return energies.filter(inst => this.cardOf(inst).energyType === type);
        return energies.filter(inst => this.energyUnits(pokemon, [inst]).some(unit => unitMatches(unit, type)));
    }

    // type のエネルギーの数（特殊エネルギーは、出すぶんを数える）
    countEnergyOfType(pokemon, type) {
        if (!this.followsCardText) return this.energiesOfType(pokemon, type).length;
        return this.energyUnits(pokemon).filter(unit => unitMatches(unit, type)).length;
    }

    // types のどれかになるエネルギーの個数（1つのエネルギーは、どれに当てはまっても1回だけ数える）
    energyUnitsOfType(pokemon, types, energies = pokemon.energies) {
        return this.energyUnits(pokemon, energies).filter(unit => types.some(type => unitMatches(unit, type))).length;
    }

    // ワザや特性の効果で、直接ベンチに出せるカードか
    //   版3までは、たねポケモンだけ。版4からは進化ポケモンもふくむ（1枚では出せないもの・決まった方法でしか出せないものは除く）
    canBePutOnBench(card) {
        if (card.kind !== 'pokemon') return false;
        if (!this.followsCardDetails) return card.stage === 0;
        return card.rule !== 'vunion' && !card.ability?.cannotPlayFromHand;
    }

    // 効果でベンチに直接置いたことを知らせる（版3までは、知らせない効果がある）
    announceBenched(player, pokemon) {
        if (this.followsCardDetails) this.hookAll('onPokemonBenched', player, pokemon);
    }

    // どうぐの枚数（版3までは、2枚以上ついていても1枚と数える）
    toolCount(pokemon) {
        if (!this.followsCardDetails) return pokemon.tool ? 1 : 0;
        return this.toolsOf(pokemon).length;
    }

    // ついているどうぐをトラッシュする（版4からは全部。版3までは1枚）
    discardTools(pokemon) {
        if (!this.followsCardDetails) {
            this.discardTool(pokemon);
            return;
        }
        [...this.toolsOf(pokemon)].forEach(inst => this.discardTool(pokemon, inst));
    }

    // 効果でサイドをとった枚数の記録（版4から。自分の番にとったものだけ。きぜつでとるときと同じ数え方）
    recordPrizesTaken(taker, count) {
        if (!this.followsCardDetails || taker.id !== this.current || count === 0) return;
        const before = taker.prizesTakenLog?.turn === this.turn ? taker.prizesTakenLog.count : 0;
        taker.prizesTakenLog = { turn: this.turn, count: before + count };
    }

    // 特性の「〜したとき」を使うか聞く（進化させたとき・ベンチに出したとき・バトル場に出たとき）
    triggerAbility(player, pokemon, type) {
        const card = this.topCard(pokemon);
        const ability = card.ability;
        if (ability?.type !== type || this.abilitySuppressed(pokemon)) return;
        if (ability.canUse && !ability.canUse(this, player, pokemon)) return;
        this.runNext(() => this.promptConfirm({
            player,
            title: `特性「${ability.name}」を使いますか？`,
            card: pokemon.cards[pokemon.cards.length - 1].id,
            purpose: `ability-${card.id}`,
            // CPU は、特性の cpuWants が「使いたい」と言うときだけ使う（書かれていなければ使う）
            cpuAnswer: game => (ability.cpuWants ? Boolean(ability.cpuWants(game, player, pokemon)) : true),
            callback: yes => {
                if (!yes) return;
                this.log(`${card.name}の特性「${ability.name}」`);
                this.turnState.abilityNamesUsed.push(ability.name);
                this.withSource({ player, kind: 'ability', card, pokemon }, () => ability.use(this, player, pokemon));
            }
        }));
    }

    // ===== 場の情報 =====

    createPokemon(inst, { faceDown = false } = {}) {
        return {
            id: inst.uid,
            cards: [inst],
            energies: [],
            tool: null,
            tool2: null, // 2枚目のポケモンのどうぐ（特性でつけられるときだけ）
            extraTools: [], // 3枚目からのどうぐ（ドンのふところ）
            damage: 0,
            rotation: null,
            poisoned: false,
            poisonDamage: null, // どくで受けるダメージ（null なら10）
            burned: false,
            effects: [],
            enteredTurn: this.turn,
            movedToActiveTurn: -1, // ベンチからバトル場に出た番
            healedTurn: -1, // HP を回復した番
            evolvedFrom: null, // { name, turn }：最後に進化したときの進化元の名前と、その番
            faceDown
        };
    }

    // lostPokemon：ポケモンのカードは、トラッシュではなくロストゾーンに置く
    removeFromPlay(player, pokemon, { lostPokemon = false, toHand = false } = {}) {
        if (player.active === pokemon) player.active = null;
        else this.removeCard(player.bench, pokemon);
        this.resetForms(pokemon.cards);
        (lostPokemon ? player.lostZone : toHand ? player.hand : player.discard).push(...pokemon.cards);
        if (toHand) this.log(`${player.name}は${pokemon.cards.map(inst => this.cardName(inst)).join('と')}を手札にもどした`);
        player.discard.push(...pokemon.energies, ...this.toolsOf(pokemon));
    }

    // 場では別の形で働くカード（たねポケモンとして出した化石など）は、inst.form の形の定義を返す
    cardOf(inst) {
        // 版5までの対局は、直す前のカードの中身を使う
        const old = !this.followsCardRecheck && CARDS_BEFORE_6[inst.id];
        return old || getCard(inst.form ? `${inst.id}#${inst.form}` : inst.id);
    }

    // トレーナーズ（化石など）を、たねポケモンとしてベンチに出す（カードの定義に「<ID>#pokemon」の形がある）
    playAsPokemon(player, inst) {
        if (player.bench.length >= this.benchLimit(player)) {
            player.discard.push(inst);
            return;
        }
        inst.form = 'pokemon';
        const pokemon = this.createPokemon(inst);
        player.bench.push(pokemon);
        this.log(`${player.name}は${this.cardName(inst)}をたねポケモンとしてベンチに出した`);
        this.hookAll('onPokemonBenched', player, pokemon);
    }

    // 場を離れたカードは、もとの形にもどす
    resetForms(insts) {
        insts.forEach(inst => { delete inst.form; });
    }

    cardName(inst) {
        return this.cardOf(inst).name;
    }

    topCard(pokemon) {
        return this.cardOf(pokemon.cards[pokemon.cards.length - 1]);
    }

    // 最大HP（どうぐ・スタジアム・特性などのフック maxHp で変わる）
    maxHp(pokemon) {
        return Math.max(0, this.topCard(pokemon).hp + this.hookSum('maxHp', pokemon));
    }

    // にげるためのエネルギーの数（フック retreatCost で変わる）
    retreatCost(pokemon) {
        return Math.max(0, this.topCard(pokemon).retreat + this.hookSum('retreatCost', pokemon));
    }

    // エネルギーが足りるか。タイプの指定から先に割り当て（同じタイプ → どのタイプにもなるもの）、残りで無色をまかなう
    canPayCost(pokemon, cost) {
        const pool = this.energyUnits(pokemon);
        // 'psychic|darkness' のように、どれか1つのタイプになるエネルギーもある
        const fits = (unit, type) => unit.includes('|') && unit.split('|').includes(type);
        for (const type of cost.filter(type => type !== 'colorless')) {
            let index = pool.indexOf(type);
            if (index === -1) index = pool.findIndex(unit => fits(unit, type));
            if (index === -1) index = pool.indexOf('any');
            if (index === -1) return false;
            pool.splice(index, 1);
        }
        return pool.length >= cost.filter(type => type === 'colorless').length;
    }

    inPlay(player) {
        const list = player.active ? [player.active] : [];
        for (const pokemon of player.bench) if (pokemon) list.push(pokemon);
        return list;
    }

    // 効果の関数が抱えた物（ポケモン・プレイヤー・カード）を、この盤面の物にする（あとから動く関数は、抱えた物を必ずこれに通す）
    //   対戦そのものでは同じ物が返る。CPU の先読みの写し（origins に、元の物との対応表がある）では、写した物が返る
    local(value) {
        for (const origin of this.origins ?? []) value = origin.get(value) ?? value;
        return value;
    }

    ownPokemon(player, pokemonId) {
        return this.inPlay(player).find(pokemon => pokemon.id === pokemonId) ?? null;
    }

    ownerOf(pokemon) {
        for (const player of this.players) if (player.active === pokemon ? Boolean(pokemon) : pokemon && player.bench.includes(pokemon)) return player;
        return undefined;
    }

    opponentOf(player) {
        return this.players[1 - player.id];
    }

    prizesTaken(player) {
        return PRIZE_COUNT - player.prizes.length;
    }

    removeCard(list, item) {
        const index = list.indexOf(item);
        if (index !== -1) list.splice(index, 1);
    }

    // カードを動かす。トラッシュから手札・山札へは、トラッシュから動かせないカード（lockedInDiscard）なら動かさない。動かせたら true
    moveCard(from, to, item) {
        const owner = this.players.find(player => player.discard === from);
        if (owner && (to === owner.hand || to === owner.deck) && this.isDiscardLocked(item)) {
            this.log(`${this.cardName(item)}はトラッシュから動かせない`);
            return false;
        }
        // ポケモンからエネルギーを動かすとき（守られていれば動かさない）
        if (this.effectSource?.kind === 'trainer') {
            const holder = this.players.flatMap(player => this.inPlay(player)).find(pokemon => pokemon.energies === from);
            if (holder) {
                const side = this.ownerOf(holder);
                const zone = to === side.discard ? 'discard' : to === side.hand ? 'hand' : to === side.deck ? 'deck' : null;
                if (zone && this.energyKept(holder, item, zone)) return false;
            }
        }
        this.removeCard(from, item);
        to.push(item);
        const loser = this.players.find(player => player.hand === from && player.discard === to);
        if (loser) this.afterDiscardedFromHand(loser, item);
        return true;
    }

    // to を付けたログは、そのプレイヤーにだけ見せる
    log(text, { to = null } = {}) {
        this.logs.push({ text, to });
    }

    // 演出のための出来事を残す（記録から再現しても同じになる）
    event(type, data) {
        this.events.push({ seq: ++this.eventSeq, type, ...data });
        if (this.events.length > EVENT_LIMIT) this.events.shift();
    }

    // ===== 手順と選択 =====

    // 次に行う手順を先頭に足す。いま動いている効果の出どころ（effectSource）は、足した手順にも引き継ぐ
    runNext(...steps) {
        const source = this.effectSource;
        this.effectQueue.unshift(...steps.map(step => (source ? () => this.withSource(source, step) : step)));
    }

    // 効果の出どころ { player, kind: 'attack' | 'ability' | 'trainer' | 'stadium' | 'tool' | 'energy' | 'effect', card } を決めて動かす
    // （「相手のワザや特性の効果を受けない」などを、game.isEffectBlocked が確かめるため）
    withSource(source, fn) {
        const previous = this.effectSource;
        this.effectSource = source;
        try {
            return fn();
        } finally {
            this.effectSource = previous;
        }
    }

    processEffects() {
        while (!this.pendingPrompt && this.effectQueue.length > 0 && this.phase !== 'end') {
            const step = this.effectQueue.shift();
            step();
        }
    }

    // カードを min〜max 枚選ばせる。callback には選んだカードの配列が渡る
    // ほかの値（cpuAnswer：CPU の答え方 (game, prompt) => 答え、など）は、そのまま選択に残す
    promptCards({ player, cards, min, max, title, purpose, callback, ...extra }) {
        const list = [...cards];
        this.setPrompt({ ...extra, type: 'cards', player, cards: list, min, max, title, purpose, callback: indices => callback(indices.map(index => list[index])) });
    }

    // 場のポケモンを選ばせる。callback には選んだポケモンの配列が渡る（amount など、ほかの値はそのまま選択に残す）
    promptPokemon({ player, pokemon, min, max, title, purpose, callback, ...extra }) {
        const list = [...pokemon];
        this.setPrompt({ ...extra, type: 'pokemon', player, pokemon: list, min, max, title, purpose, callback: indices => callback(indices.map(index => list[index])) });
    }

    // 文字の選択肢から選ばせる。callback には選んだインデックスの配列が渡る
    promptChoose({ player, options, min = 1, max = 1, title, purpose, callback, ...extra }) {
        this.setPrompt({ ...extra, type: 'choose', player, options, min, max, title, purpose, callback });
    }

    promptConfirm({ player, title, card = null, purpose, callback, ...extra }) {
        this.setPrompt({ ...extra, type: 'confirm', player, title, card, purpose, callback });
    }

    setPrompt(prompt) {
        this.promptCount++;
        this.pendingPrompt = { ...prompt, id: this.promptCount, source: this.effectSource ?? null };
    }

    promptItems(prompt) {
        if (prompt.type === 'cards') return prompt.cards;
        if (prompt.type === 'pokemon') return prompt.pokemon;
        if (prompt.type === 'choose') return prompt.options;
        return [];
    }

    resolvePrompt(answer) {
        const prompt = this.pendingPrompt;
        this.pendingPrompt = null;
        // 選択を出した効果の出どころのまま、続きを動かす
        this.withSource(prompt.source, () => prompt.callback(prompt.type === 'confirm' ? Boolean(answer) : answer));
    }

    // ===== 画面とCPUのための情報 =====

    // そのプレイヤーが今できる操作（画面で光らせる・CPUが選ぶ）
    // reasons：false なら、使えない理由の文は作らない（CPU は読まない。何度も呼ぶので省く）
    getLegalActions(playerId, { reasons = true } = {}) {
        const player = this.players[playerId];
        // reasons：使えない手札・ワザ・にげる・特性の理由（本体が断るときの文。説明を開いたときに出す）
        const actions = { hand: {}, handAbilities: [], discardActions: [], toolAbilities: [], attacks: [], retreat: [], abilities: [], stadium: false, endTurn: false, reasons: { hand: {}, attacks: [], retreat: null, abilities: {}, toolAbilities: {} } };
        if (this.checkMain(player)) return actions;
        const targets = this.inPlay(player).map(pokemon => pokemon.id);
        player.hand.forEach(inst => {
            const card = this.cardOf(inst);
            let list = null;
            if (card.kind === 'energy') {
                list = targets.filter(target => !this.checkAttachEnergy(player, inst.uid, target));
                if (list.length === 0) list = null;
            } else if (card.kind === 'pokemon' && card.stage === 0) {
                if (!this.checkPlayBasic(player, inst.uid)) list = [];
            } else if (card.kind === 'pokemon') {
                list = targets.filter(target => !this.checkEvolve(player, inst.uid, target));
                if (list.length === 0) list = null;
            } else if (card.trainerType === 'tool') {
                list = targets.filter(target => !this.checkPlayTrainer(player, inst.uid, target));
                if (list.length === 0) list = null;
            } else if (!this.checkPlayTrainer(player, inst.uid)) {
                list = [];
            }
            if (list) actions.hand[inst.uid] = list;
            else if (reasons) {
                const first = targets[0];
                actions.reasons.hand[inst.uid] = card.kind === 'energy' ? this.checkAttachEnergy(player, inst.uid, first)
                    : card.kind === 'pokemon' && card.stage === 0 ? this.checkPlayBasic(player, inst.uid)
                        : card.rule === 'vunion' ? this.checkEvolve(player, inst.uid, first)
                        : card.kind === 'pokemon' ? (this.inPlay(player).some(pokemon => this.topCard(pokemon).name === card.evolvesFrom)
                            ? targets.map(target => this.checkEvolve(player, inst.uid, target)).find(Boolean) ?? null
                            : `場に${card.evolvesFrom}がいない`)
                            : card.trainerType === 'tool' ? this.checkPlayTrainer(player, inst.uid, first)
                                : this.checkPlayTrainer(player, inst.uid);
            }
            if (card.ability?.type === 'hand' && !this.checkHandAbility(player, inst.uid)) actions.handAbilities.push(inst.uid);
        });
        const attacks = player.active ? this.attacksOf(player.active) : [];
        const blocked = attacks.map((_, index) => this.checkAttack(player, index) ?? null);
        if (reasons) actions.reasons.attacks = blocked;
        actions.attacks = blocked.map(reason => !reason);
        // ベンチから使えるワザ（{ pokemon, index, reason }。reason が null なら使える）
        actions.benchAttacks = player.bench.flatMap(pokemon => this.attacksOf(pokemon).flatMap((attack, index) => (attack.fromBench
            ? [{ pokemon: pokemon.id, index, reason: this.checkAttack(player, index, pokemon.id) ?? null }] : [])));
        actions.retreat = player.bench.map(pokemon => pokemon.id).filter(id => !this.checkRetreat(player, id));
        if (reasons && actions.retreat.length === 0) actions.reasons.retreat = this.checkRetreat(player, player.bench[0]?.id);
        // 特性を使うボタンがあるはずのポケモンだけ、使えない理由を残す
        for (const [from, key] of [[null, 'abilities'], ['tool', 'toolAbilities']]) {
            actions[key] = targets.filter(id => {
                const error = this.checkAbility(player, id, from);
                if (reasons && error && this.activatedAbility(this.ownPokemon(player, id), from)?.type === 'activated') actions.reasons[key][id] = error;
                return !error;
            });
        }
        // トラッシュから使える効果（同じ名前のカードは1つにまとめる）
        const labels = new Set();
        player.discard.forEach(inst => {
            if (!this.discardActionOf(inst) || this.checkDiscardAction(player, inst.uid)) return;
            const label = this.discardActionOf(inst).label(this.cardOf(inst));
            if (labels.has(label)) return;
            labels.add(label);
            actions.discardActions.push({ uid: inst.uid, label });
        });
        actions.stadium = !this.checkStadium(player);
        actions.endTurn = true;
        return actions;
    }

    typeName(type) {
        return TYPE_NAMES[type] ?? type;
    }
}

export { isBasicEnergy };
