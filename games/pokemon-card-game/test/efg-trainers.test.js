import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { expandDeck } from '../public/js/decks.js';
import { CARDS } from '../public/js/card-data.js';
import { CATALOG } from '../public/js/cards/catalog.js';
import { startedGame, arrange, answer, C, PLAYERS } from './helpers.js';

// エクストラ（E〜G）のトレーナーズ・特殊エネルギーの効果：種類ごとの代表的なもの

const LIGHTNING = 'basic-lightning-energy';
const FIRE = 'basic-fire-energy';
const WATER = 'basic-water-energy';

// 名前からカードのIDを引く（同じ名前が何枚あっても、最初の1つ）
const ID = name => Object.values(CARDS).find(card => card.name === name).id;
const find = test => Object.values(CARDS).find(card => card.supported && test(card));

// 3ターン目（どちらも最初の番を終えた後）の、手番のプレイヤーの番にする
function midGame(seed = 1) {
    const game = startedGame(seed);
    game.turn = 3;
    game.players.forEach(player => { player.turnsTaken = 2; });
    game.turnState = { ...game.turnState, energyAttached: false, supporterPlayed: false, stadiumPlayed: false, stadiumUsed: false };
    return { game, me: game.current, opp: 1 - game.current };
}

function play(game, playerId, name, target) {
    const inst = game.players[playerId].hand.find(card => game.cardName(card) === name);
    if (!inst) throw new Error(`手札に${name}がない`);
    return game.applyCommand(playerId, { type: 'playTrainer', uid: inst.uid, target });
}

const handNames = (game, player) => player.hand.map(inst => game.cardName(inst));
const filler = (n = 10) => Array(n).fill(C.potion);

// ワザのダメージを1回与える（ワザの出どころで、ワザを使ったポケモンを覚えて）。与えたダメージを返す
function hit(game, attackerPlayer, target, amount, { knockout = false } = {}) {
    const attacker = attackerPlayer.active;
    const ctx = { game, player: attackerPlayer, opponent: game.opponentOf(attackerPlayer), attacker, defender: target, attack: { name: 'テスト' }, damage: amount, failed: false, dealt: 0 };
    let dealt = 0;
    game.withSource({ player: attackerPlayer, kind: 'attack', card: game.topCard(attacker), pokemon: attacker }, () => {
        game.currentAttack = ctx;
        dealt = game.dealAttackDamage(ctx, target, amount);
        if (knockout) {
            game.resolvingAttack = true;
            game.checkKnockouts();
            game.resolvingAttack = false;
            game.processEffects();
        }
    });
    game.currentAttack = null;
    return dealt;
}

const types = type => find(card => card.kind === 'pokemon' && card.stage === 0 && card.type === type && !card.rule && card.hp >= 100).id;

describe('エクストラ：効果のあるトレーナーズの数', () => {
    it('動かないのは、ロストゾーン・トラッシュからの起動効果・どうぐが特性を与えるもの・ワザのデータがないものだけ', () => {
        const unsupported = CATALOG.filter(card => card.kind !== 'pokemon' && !CARDS[card.id].supported).map(card => card.name).sort();
        expect(unsupported).toEqual([
            'アクロマの実験', 'カビゴンドール', 'ザクロ', 'ミラージュゲート', 'メリッサ', 'ロストシティ', 'ロストスイーパー',
            'いちげきの巻物 牙竜の巻', 'いちげきの巻物 貫通の巻', '森の封印石', '空の封印石'
        ].sort());
    });
    it('特殊エネルギーは、すべて動く', () => {
        expect(CATALOG.filter(card => card.kind === 'energy' && !CARDS[card.id].supported)).toEqual([]);
    });
    it('「いちげき」「れんげき」「フュージョン」の印がポケモンにつく', () => {
        expect(find(card => card.strike === 'single' && card.kind === 'pokemon')).toBeTruthy();
        expect(find(card => card.strike === 'rapid' && card.kind === 'pokemon')).toBeTruthy();
        expect(find(card => card.strike === 'fusion' && card.kind === 'pokemon')).toBeTruthy();
    });
});

describe('グッズ', () => {
    it('スーパーボール：山札の上から7枚を見て、ポケモンを1枚手札に加える。残りは山札にもどして切る', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { hand: [ID('スーパーボール')], deck: [C.potion, C.pikachu, C.potion, C.guy, C.charmander, C.potion, C.potion, C.pikachu, C.potion] });
        expect(play(game, me, 'スーパーボール')).toBe(true);
        expect(game.pendingPrompt.cards.map(inst => inst.id).sort()).toEqual([C.charmander, C.pikachu].sort());
        answer(game, [C.pikachu]);
        expect(handNames(game, player)).toEqual(['ピカチュウ']);
        expect(player.deck.length).toBe(8);
    });

    it('クロスシーバー：2枚同時にしか使えない。トラッシュのポケモンかサポートを手札に加える', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { hand: [ID('クロスシーバー')] });
        player.discard = [C.pikachu, C.guy, C.potion].map(id => ({ uid: `d${id}`, id }));
        expect(play(game, me, 'クロスシーバー')).toBe(false);
        player.hand.push({ uid: 'x2', id: ID('クロスシーバー') });
        expect(play(game, me, 'クロスシーバー')).toBe(true);
        expect(game.pendingPrompt.cards.map(inst => inst.id).sort()).toEqual([C.guy, C.pikachu].sort());
        answer(game, [C.guy]);
        expect(handNames(game, player)).toEqual(['ガイ']);
        expect(player.discard.filter(inst => game.cardName(inst) === 'クロスシーバー').length).toBe(2);
    });

    it('ヒスイのヘビーボール：サイドのたねポケモンと入れ替えて手札に加え、このカードはサイドに置く', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { hand: [ID('ヒスイのヘビーボール')], prizes: [C.potion, C.pikachu, C.potion, C.guy, C.potion, C.potion] });
        expect(play(game, me, 'ヒスイのヘビーボール')).toBe(true);
        answer(game, [C.pikachu]);
        expect(handNames(game, player)).toEqual(['ピカチュウ']);
        expect(player.prizes.length).toBe(6);
        expect(player.prizes.some(inst => game.cardName(inst) === 'ヒスイのヘビーボール')).toBe(true);
        expect(player.discard.some(inst => game.cardName(inst) === 'ヒスイのヘビーボール')).toBe(false);
    });

    it('クワッドストーン：1枚ならバトルポケモンを10回復。4枚同時なら全員のHPをすべて回復', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { hand: [ID('クワッドストーン')], active: { id: C.pikachu, damage: 40 }, bench: [{ id: C.charmander, damage: 60 }] });
        expect(play(game, me, 'クワッドストーン')).toBe(true);
        expect(player.active.damage).toBe(30);

        arrange(game, me, { hand: Array(4).fill(ID('クワッドストーン')) });
        game.turnState.supporterPlayed = false;
        expect(play(game, me, 'クワッドストーン')).toBe(true);
        game.applyCommand(me, { type: 'answer', answer: true });
        expect(player.active.damage).toBe(0);
        expect(player.bench[0].damage).toBe(0);
        expect(player.hand.length).toBe(0);
    });

    it('あなぬけのヒモ：相手から、おたがいのバトルポケモンをベンチポケモンと入れ替える', () => {
        const { game, me, opp } = midGame();
        arrange(game, me, { hand: [ID('あなぬけのヒモ')], active: C.pikachu, bench: [C.charmander] });
        const other = arrange(game, opp, { active: C.pikachu, bench: [C.magnemite] });
        expect(play(game, me, 'あなぬけのヒモ')).toBe(true);
        expect(game.pendingPrompt.player.id).toBe(opp);
        answer(game, [other.bench[0]]);
        expect(game.pendingPrompt.player.id).toBe(me);
        answer(game, [game.players[me].bench[0]]);
        expect(game.topCard(other.active).name).toBe('コイル');
        expect(game.topCard(game.players[me].active).name).toBe('ヒトカゲ');
    });

    it('なぞの化石は特殊状態になる。古びたかいの化石はならない', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { hand: [ID('なぞの化石'), ID('古びたかいの化石')], active: C.pikachu, bench: [] });
        expect(play(game, me, 'なぞの化石')).toBe(true);
        expect(play(game, me, '古びたかいの化石')).toBe(true);
        const [mystery, shell] = player.bench;
        expect(game.maxHp(mystery)).toBe(60);
        game.addCondition(mystery, 'asleep');
        game.addCondition(shell, 'asleep');
        expect(game.hasCondition(mystery, 'asleep')).toBe(true);
        expect(game.hasCondition(shell, 'asleep')).toBe(false);
    });

    it('ダメージポンプ：ダメカンを2個まで、別のポケモンにのせ替える', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { hand: [ID('ダメージポンプ')], active: { id: C.pikachu, damage: 30 }, bench: [C.charmander] });
        expect(play(game, me, 'ダメージポンプ')).toBe(true);
        answer(game, [player.active]);
        game.applyCommand(me, { type: 'answer', answer: [1] });
        answer(game, [player.bench[0]]);
        answer(game, [player.bench[0]]);
        expect(player.active.damage).toBe(10);
        expect(player.bench[0].damage).toBe(20);
    });

    it('カウンターキャッチャー：サイドの残りが相手より多いときだけ使える', () => {
        const { game, me, opp } = midGame();
        arrange(game, me, { hand: [ID('カウンターキャッチャー')], prizes: filler(5) });
        arrange(game, opp, { active: C.pikachu, bench: [C.charmander], prizes: filler(5) });
        expect(play(game, me, 'カウンターキャッチャー')).toBe(false);
        game.players[me].prizes = filler(6);
        expect(play(game, me, 'カウンターキャッチャー')).toBe(true);
        answer(game, [game.players[opp].bench[0]]);
        expect(game.topCard(game.players[opp].active).name).toBe('ヒトカゲ');
    });
});

describe('ポケモンのどうぐ', () => {
    function attackWith(tool, targetId = C.charmander) {
        const { game, me, opp } = midGame();
        arrange(game, me, { active: { id: C.pikachu, energies: [LIGHTNING, LIGHTNING], tool } });
        const target = arrange(game, opp, { active: targetId, bench: [C.magnemite] }).active;
        game.applyCommand(me, { type: 'attack', index: 1 });
        return target.damage;
    }

    it('耐火グローブ：相手のバトル場の[炎]ポケモンへのダメージ+30', () => {
        expect(attackWith(null)).toBe(30);
        expect(attackWith(ID('耐火グローブ'))).toBe(60);
        expect(attackWith(ID('耐火グローブ'), C.pikachu)).toBe(30);
    });

    it('ばつぐんグラス：弱点を×3で計算する', () => {
        const weakToLightning = find(card => card.kind === 'pokemon' && card.stage === 0 && card.weakness === 'lightning' && card.hp >= 150 && !card.attacks.some(attack => attack.text)).id;
        expect(attackWith(null, weakToLightning)).toBe(60);
        expect(attackWith(ID('ばつぐんグラス'), weakToLightning)).toBe(90);
    });

    it('パニックマスク：残りHPが40以下の相手のポケモンから、ワザのダメージを受けない', () => {
        const { game, me, opp } = midGame();
        const mine = arrange(game, me, { active: { id: C.pikachu, tool: ID('パニックマスク') } });
        const other = arrange(game, opp, { active: { id: C.charmander, damage: 40 } });
        expect(hit(game, other, mine.active, 30)).toBe(0);
        other.active.damage = 50;
        expect(hit(game, other, mine.active, 30)).toBe(0);
        other.active.damage = 30;
        expect(hit(game, other, mine.active, 30)).toBe(30);
    });

    it('ツールジャマー：バトル場にいるかぎり、相手のバトルポケモンのどうぐの効果がなくなる', () => {
        const { game, me, opp } = midGame();
        const mine = arrange(game, me, { active: { id: C.pikachu, tool: ID('ツールジャマー') }, bench: [C.charmander] });
        const other = arrange(game, opp, { active: { id: C.pikachu, tool: ID('げんきのハチマキ') } });
        expect(hit(game, other, mine.active, 30)).toBe(30);
        // ツールジャマーがベンチにいるなら、効果は出ない
        const jammer = mine.active;
        mine.active = mine.bench.shift();
        mine.bench.push(jammer);
        expect(hit(game, other, mine.active, 30)).toBe(40);
    });

    it('からくりアーム：ねむりでもワザが使える', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { active: { id: C.pikachu, energies: [LIGHTNING] } });
        game.addCondition(player.active, 'asleep');
        expect(game.checkAttack(player, 0)).not.toBeNull();
        player.active.tool = { uid: 'arm', id: ID('からくりアーム') };
        expect(game.checkAttack(player, 0)).toBeNull();
    });

    it('ワザマシン やみうち：ダメカンのある相手のポケモン1匹に100ダメージ。自分の番の終わりにトラッシュする', () => {
        const { game, me, opp } = midGame();
        const player = arrange(game, me, { active: { id: C.pikachu, energies: [LIGHTNING, LIGHTNING, LIGHTNING], tool: ID('ワザマシン やみうち') } });
        const other = arrange(game, opp, { active: C.pikachu, bench: [{ id: types('water'), damage: 10 }, types('fire')] });
        const target = other.bench[0];
        const index = game.attacksOf(player.active).findIndex(attack => attack.name === 'やみうち');
        expect(index).toBe(2);
        expect(game.applyCommand(me, { type: 'attack', index })).toBe(true);
        answer(game, [target]);
        expect(target.damage).toBe(110);
        expect(player.active.tool).toBeNull();
        expect(player.discard.some(inst => game.cardName(inst) === 'ワザマシン やみうち')).toBe(true);
    });

    it('ワザマシン かじばのいっぱつ：相手のサイドが1枚のときにしか使えない', () => {
        const { game, me, opp } = midGame();
        const player = arrange(game, me, { active: { id: C.pikachu, energies: [LIGHTNING, LIGHTNING, LIGHTNING], tool: ID('ワザマシン かじばのいっぱつ') } });
        arrange(game, opp, { active: C.pikachu, prizes: filler(2) });
        expect(game.checkAttack(player, 2)).not.toBeNull();
        game.players[opp].prizes = filler(1);
        expect(game.checkAttack(player, 2)).toBeNull();
    });

    it('パトロールキャップ：バトル場にいるかぎり、相手の効果で山札をトラッシュされない', () => {
        const { game, me, opp } = midGame();
        const player = arrange(game, me, { active: { id: C.pikachu, tool: ID('パトロールキャップ') }, deck: filler(8) });
        game.withSource({ player: game.players[opp], kind: 'trainer', trainerType: 'item', fromHand: true }, () => game.millDeck(player, 3));
        expect(player.deck.length).toBe(8);
        player.active.tool = null;
        game.withSource({ player: game.players[opp], kind: 'trainer', trainerType: 'item', fromHand: true }, () => game.millDeck(player, 3));
        expect(player.deck.length).toBe(5);
    });

    it('災いの箱：HPまんたんの「ポケモンV」がワザできぜつしたとき、ワザを使ったポケモンにダメカンを8個のせる', () => {
        const { game, me, opp } = midGame();
        const v = find(card => card.rule === 'v' && card.stage === 0 && card.hp <= 230).id;
        const mine = arrange(game, me, { active: { id: v, tool: ID('災いの箱') }, bench: [C.charmander] });
        const other = arrange(game, opp, { active: C.magnemite, bench: [C.charmander] });
        hit(game, other, mine.active, 999, { knockout: true });
        expect(other.active.damage).toBe(80);
        expect(mine.discard.length).toBeGreaterThan(0);

        // HPがまんたんでなかったときは、のらない
        const second = arrange(game, me, { active: { id: v, tool: ID('災いの箱'), damage: 10 }, bench: [C.charmander] });
        const attacker = arrange(game, opp, { active: C.pikachu, bench: [C.charmander] });
        hit(game, attacker, second.active, 999, { knockout: true });
        expect(attacker.active.damage).toBe(0);
    });

    it('リベンジパンチ：ワザのダメージできぜつしたとき、ワザを使ったポケモンにダメカンを4個のせる', () => {
        const { game, me, opp } = midGame();
        const mine = arrange(game, me, { active: { id: C.pikachu, tool: ID('リベンジパンチ') }, bench: [C.charmander] });
        const other = arrange(game, opp, { active: C.pikachu, bench: [C.charmander] });
        hit(game, other, mine.active, 999, { knockout: true });
        expect(other.active.damage).toBe(40);
        expect(mine.discard.some(inst => game.cardName(inst) === 'リベンジパンチ')).toBe(true);
    });

    it('学習装置：きぜつしたバトルポケモンの基本エネルギーを、このカードをつけているポケモンにつけ替える', () => {
        const { game, me, opp } = midGame();
        const mine = arrange(game, me, { active: { id: C.pikachu, energies: [LIGHTNING, FIRE] }, bench: [C.magnemite, { id: C.charmander, tool: ID('学習装置') }] });
        const other = arrange(game, opp, { active: C.pikachu, bench: [C.charmander] });
        hit(game, other, mine.active, 999, { knockout: true });
        while (game.pendingPrompt && game.pendingPrompt.purpose !== 'learning-device') answer(game, game.pendingPrompt.type === 'pokemon' ? [game.pendingPrompt.pokemon[0]] : [0]);
        expect(game.pendingPrompt.purpose).toBe('learning-device');
        const holder = mine.bench.find(pokemon => pokemon.tool);
        answer(game, [FIRE]);
        expect(holder.energies.map(inst => inst.id)).toEqual([FIRE]);
    });

    it('葉隠れポンチョ：「ポケモンVSTAR・VMAX」は、相手が手札から出したサポートの効果を受けない', () => {
        const { game, me, opp } = midGame();
        const vmax = find(card => card.rule === 'vmax').id;
        const mine = arrange(game, me, { active: { id: vmax, tool: ID('葉隠れポンチョ') } });
        const other = game.players[opp];
        const supporter = { player: other, kind: 'trainer', trainerType: 'supporter', fromHand: true };
        const item = { player: other, kind: 'trainer', trainerType: 'item', fromHand: true };
        expect(game.withSource(supporter, () => game.canAffect(mine.active, 'switch'))).toBe(false);
        expect(game.withSource(item, () => game.canAffect(mine.active, 'switch'))).toBe(true);
    });

    it('大地の封印石：「ポケモンV」が、相手の「ポケモンV」の残りHPを100にする VSTARパワーのワザを使える', () => {
        const { game, me, opp } = midGame();
        const v = find(card => card.rule === 'v' && card.stage === 0).id;
        const target = find(card => card.rule === 'v' && card.stage === 0 && card.hp >= 200).id;
        const player = arrange(game, me, { active: { id: v, energies: [LIGHTNING, LIGHTNING, LIGHTNING], tool: ID('大地の封印石') } });
        const other = arrange(game, opp, { active: target, bench: [target] });
        const index = game.attacksOf(player.active).findIndex(attack => attack.name === 'スターグラビティー');
        expect(index).toBeGreaterThanOrEqual(0);
        expect(game.applyCommand(me, { type: 'attack', index })).toBe(true);
        expect(game.maxHp(other.active) - other.active.damage).toBe(100);
        expect(game.maxHp(other.bench[0]) - other.bench[0].damage).toBe(100);
        expect(player.vstarUsed).toBe(true);
    });

    it('ゴージャスマント：「ルールを持つポケモン」以外の最大HP+100、きぜつしたときのサイドが1枚多い', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { active: { id: C.pikachu, tool: ID('ゴージャスマント') } });
        expect(game.maxHp(player.active)).toBe(170);
        expect(game.hookSum('prizeModifier', player.active, player, { byAttack: true })).toBe(1);
    });

    it('きんきゅうゼリー：番の終わりに、残りHPが30以下でダメカンがあるなら120回復して、トラッシュする', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { active: { id: C.pikachu, damage: 20 }, bench: [{ id: types('fire'), damage: 10, tool: ID('きんきゅうゼリー') }] });
        const holder = player.bench[0];
        game.hookAll('onTurnEnd', game.players[game.current]);
        expect(holder.tool).not.toBeNull();
        holder.damage = game.maxHp(holder) - 30;
        const before = holder.damage;
        game.hookAll('onTurnEnd', game.players[1 - game.current]);
        expect(holder.damage).toBe(Math.max(0, before - 120));
        expect(holder.tool).toBeNull();
    });
});

describe('スタジアム', () => {
    it('エイチ湖：[W]か[F]エネルギーがついているポケモンが受けるワザのダメージ-20', () => {
        const { game, me, opp } = midGame();
        game.stadium = { inst: { uid: 's', id: ID('エイチ湖') }, owner: me };
        const mine = arrange(game, me, { active: { id: C.charmander, energies: [WATER] }, bench: [C.charmander] });
        const other = arrange(game, opp, { active: C.pikachu });
        expect(hit(game, other, mine.active, 30)).toBe(10);
        mine.active.energies = [{ uid: 'f1', id: FIRE }];
        expect(hit(game, other, mine.active, 30)).toBe(30);
    });

    it('崩れたスタジアム：ベンチは4匹になる。出したとき、多いベンチはトラッシュする', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { hand: [ID('崩れたスタジアム')], active: C.pikachu, bench: [C.charmander, C.pikachu, C.magnemite, C.charmander, C.pikachu] });
        expect(game.benchLimit(player)).toBe(5);
        expect(play(game, me, '崩れたスタジアム')).toBe(true);
        expect(game.benchLimit(player)).toBe(4);
        expect(game.pendingPrompt.purpose).toBe('bench-overflow');
        answer(game, [player.bench[0]]);
        expect(player.bench.length).toBe(4);
    });

    it('スケーターズパーク：にげるときにトラッシュする基本エネルギーは、手札にもどる', () => {
        const { game, me } = midGame();
        game.stadium = { inst: { uid: 's', id: ID('スケーターズパーク') }, owner: me };
        const player = arrange(game, me, { hand: [], active: { id: C.pikachu, energies: [FIRE] }, bench: [C.charmander] });
        expect(game.applyCommand(me, { type: 'retreat', target: player.bench[0].id })).toBe(true);
        expect(player.hand.map(inst => inst.id)).toEqual([FIRE]);
        expect(player.discard.length).toBe(0);
    });

    it('シンオウ神殿：特殊エネルギーの効果がなくなり、[C]エネルギー1個ぶんになる', () => {
        const { game, me, opp } = midGame();
        const mine = arrange(game, me, { active: { id: C.charmander, energies: [ID('ダブルターボエネルギー')] } });
        const other = arrange(game, opp, { active: C.pikachu });
        expect(game.energyUnits(mine.active)).toEqual(['colorless', 'colorless']);
        expect(hit(game, mine, other.active, 50)).toBe(30);
        other.active.damage = 0;
        game.stadium = { inst: { uid: 's', id: ID('シンオウ神殿') }, owner: me };
        expect(game.energyUnits(mine.active)).toEqual(['colorless']);
        expect(hit(game, mine, other.active, 50)).toBe(50);
    });

    it('大口の沼：手札からたねポケモンをベンチに出すたび、そのポケモンにダメカンを2個のせる', () => {
        const { game, me } = midGame();
        game.stadium = { inst: { uid: 's', id: ID('大口の沼') }, owner: me };
        const player = arrange(game, me, { hand: [C.charmander], active: C.pikachu, bench: [] });
        expect(game.applyCommand(me, { type: 'playBasic', uid: player.hand[0].uid })).toBe(true);
        expect(player.bench[0].damage).toBe(20);
    });

    it('サイクリングロード：自分の番に1回、手札の基本エネルギーを1枚トラッシュするなら、山札を1枚引いてよい', () => {
        const { game, me } = midGame();
        game.stadium = { inst: { uid: 's', id: ID('サイクリングロード') }, owner: 1 - me };
        const player = arrange(game, me, { hand: [FIRE, C.potion], deck: filler(5), active: C.pikachu });
        expect(game.applyCommand(me, { type: 'useStadium' })).toBe(true);
        answer(game, [FIRE]);
        expect(player.hand.length).toBe(2);
        expect(player.hand.some(inst => inst.id === FIRE)).toBe(false);
        expect(game.applyCommand(me, { type: 'useStadium' })).toBe(false);
    });

    it('ポケモンリーグ本部：おたがいのたねポケモンがワザを使うためのエネルギーが、無色1個ぶん多くなる', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { active: { id: C.pikachu, energies: [LIGHTNING] } });
        expect(game.checkAttack(player, 0)).toBeNull();
        game.stadium = { inst: { uid: 's', id: ID('ポケモンリーグ本部') }, owner: me };
        expect(game.checkAttack(player, 0)).not.toBeNull();
    });
});

describe('サポート', () => {
    it('ペリーラ：自分の手札が、相手の手札の枚数より1枚多くなるまで引く', () => {
        const { game, me, opp } = midGame();
        const player = arrange(game, me, { hand: [ID('ペリーラ'), C.potion], deck: filler(10) });
        arrange(game, opp, { hand: filler(6) });
        expect(play(game, me, 'ペリーラ')).toBe(true);
        expect(player.hand.length).toBe(7);
    });

    it('シバ：手札を山札にもどして4枚引く。前の相手の番にきぜつしていたら7枚', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { hand: [ID('シバ'), C.potion, C.potion], deck: filler(15) });
        expect(play(game, me, 'シバ')).toBe(true);
        expect(player.hand.length).toBe(4);

        arrange(game, me, { hand: [ID('シバ'), C.potion] });
        game.turnState.supporterPlayed = false;
        player.knockedOutOnOpponentTurn = game.turn - 1;
        expect(play(game, me, 'シバ')).toBe(true);
        expect(player.hand.length).toBe(7);
    });

    it('博士の研究（ナナカマド博士）：手札をすべてトラッシュし、山札を7枚引く', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { hand: [ID('博士の研究（ナナカマド博士）'), C.potion, C.potion], deck: filler(10) });
        expect(play(game, me, '博士の研究（ナナカマド博士）')).toBe(true);
        expect(player.hand.length).toBe(7);
        expect(player.discard.length).toBe(3);
    });

    it('ボスの指令（アカギ）：相手のベンチポケモンを入れ替える', () => {
        const { game, me, opp } = midGame();
        arrange(game, me, { hand: [ID('ボスの指令（アカギ）')] });
        const other = arrange(game, opp, { active: C.pikachu, bench: [C.charmander, C.magnemite] });
        expect(play(game, me, 'ボスの指令（アカギ）')).toBe(true);
        answer(game, [other.bench[1]]);
        expect(game.topCard(other.active).name).toBe('コイル');
    });

    it('セレナ：2つの効果から1つを選ぶ（手札をトラッシュして5枚にする）', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { hand: [ID('セレナ'), C.potion, C.potion, C.guy, C.charmander], deck: filler(10) });
        expect(play(game, me, 'セレナ')).toBe(true);
        answer(game, player.hand.slice(0, 3).map(inst => inst.uid));
        expect(player.hand.length).toBe(5);
        expect(player.discard.length).toBe(4);
    });

    it('ライム：山札を3枚引き、相手のバトルポケモンを、相手が選んだベンチポケモンと入れ替える', () => {
        const { game, me, opp } = midGame();
        const player = arrange(game, me, { hand: [ID('ライム')], deck: filler(10) });
        const other = arrange(game, opp, { active: C.pikachu, bench: [C.charmander] });
        expect(play(game, me, 'ライム')).toBe(true);
        expect(player.hand.length).toBe(3);
        expect(game.pendingPrompt.player.id).toBe(opp);
        answer(game, [other.bench[0]]);
        expect(game.topCard(other.active).name).toBe('ヒトカゲ');
    });

    it('ネジキ：トラッシュのたねポケモンと、場のたねポケモンを入れ替えて、入れ替えたポケモンをトラッシュする', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { hand: [ID('ネジキ')], active: { id: C.pikachu, damage: 20, energies: [LIGHTNING] } });
        player.discard = [{ uid: 'd1', id: C.charmander }];
        expect(play(game, me, 'ネジキ')).toBe(true);
        answer(game, [C.charmander]);
        if (game.pendingPrompt) answer(game, [player.active]);
        expect(game.topCard(player.active).name).toBe('ヒトカゲ');
        expect(player.active.damage).toBe(20);
        expect(player.active.energies.length).toBe(1);
        expect(player.discard.some(inst => inst.id === C.pikachu)).toBe(true);
    });

    it('シャクヤ：サイドを手札に加え、同じ枚数の手札をウラにしてサイドに置く', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { hand: [ID('シャクヤ'), C.potion, C.potion], prizes: [C.pikachu, C.guy, C.charmander, C.potion, C.potion, C.potion] });
        expect(play(game, me, 'シャクヤ')).toBe(true);
        game.applyCommand(me, { type: 'answer', answer: [0, 1] });
        expect(player.prizes.length).toBe(4);
        expect(player.hand.length).toBe(4);
        answer(game, player.hand.filter(inst => inst.id === C.potion).map(inst => inst.uid));
        expect(player.prizes.length).toBe(6);
        expect(player.hand.map(inst => game.cardName(inst)).sort()).toEqual(['ガイ', 'ピカチュウ']);
    });

    it('ミクリ：3枚引く。相手がのぞんで引いたら、自分はさらに1枚引く', () => {
        const { game, me, opp } = midGame();
        const player = arrange(game, me, { hand: [ID('ミクリ')], deck: filler(10) });
        const other = arrange(game, opp, { deck: filler(10), hand: [] });
        expect(play(game, me, 'ミクリ')).toBe(true);
        expect(player.hand.length).toBe(3);
        expect(game.pendingPrompt.player.id).toBe(opp);
        game.applyCommand(opp, { type: 'answer', answer: true });
        expect(player.hand.length).toBe(4);
        expect(other.hand.length).toBe(1);
    });

    it('ジンダイ：手札がこのカード1枚だけのときにしか使えない', () => {
        const { game, me, opp } = midGame();
        const player = arrange(game, me, { hand: [ID('ジンダイ'), C.potion], deck: filler(10), bench: [C.pikachu, C.charmander] });
        arrange(game, opp, { bench: [C.pikachu] });
        expect(play(game, me, 'ジンダイ')).toBe(false);
        player.hand = [player.hand[0]];
        expect(play(game, me, 'ジンダイ')).toBe(true);
        expect(player.hand.length).toBe(3);
    });
});

describe('特殊エネルギー', () => {
    it('ギフトエネルギー：ワザのダメージできぜつしたとき、手札が7枚になるように引く', () => {
        const { game, me, opp } = midGame();
        const mine = arrange(game, me, { hand: [C.potion, C.potion], deck: filler(10), active: { id: C.pikachu, energies: [ID('ギフトエネルギー')] }, bench: [C.charmander] });
        const other = arrange(game, opp, { active: C.pikachu });
        hit(game, other, mine.active, 999, { knockout: true });
        while (game.pendingPrompt) answer(game, game.pendingPrompt.type === 'pokemon' ? [game.pendingPrompt.pokemon[0]] : [0]);
        expect(mine.hand.length).toBe(7);
    });

    it('Vガードエネルギー：相手の「ポケモンV」から受けるワザのダメージ-30。何枚ついていても重ならない', () => {
        const { game, me, opp } = midGame();
        const v = find(card => card.rule === 'v' && card.stage === 0).id;
        const mine = arrange(game, me, { active: { id: C.pikachu, energies: [ID('Vガードエネルギー')] } });
        const other = arrange(game, opp, { active: v });
        expect(hit(game, other, mine.active, 60)).toBe(30);
        mine.active.energies = [ID('Vガードエネルギー'), ID('Vガードエネルギー')].map((id, index) => ({ uid: `vg${index}`, id }));
        expect(hit(game, other, mine.active, 60)).toBe(30);
        game.players[opp].active = game.createPokemon({ uid: 'plain', id: C.pikachu });
        expect(hit(game, other, mine.active, 60)).toBe(60);
    });

    it('ダブルターボエネルギー：[C]2個ぶん。使うワザのダメージ-20', () => {
        const { game, me, opp } = midGame();
        const mine = arrange(game, me, { active: { id: C.charmander, energies: [ID('ダブルターボエネルギー')] } });
        const other = arrange(game, opp, { active: C.pikachu });
        expect(game.energyUnits(mine.active)).toEqual(['colorless', 'colorless']);
        expect(hit(game, mine, other.active, 50)).toBe(30);
    });

    it('ジェットエネルギー：手札からベンチポケモンにつけたとき、バトルポケモンと入れ替える', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { hand: [ID('ジェットエネルギー')], active: C.pikachu, bench: [C.charmander] });
        expect(game.applyCommand(me, { type: 'attachEnergy', uid: player.hand[0].uid, target: player.bench[0].id })).toBe(true);
        expect(game.topCard(player.active).name).toBe('ヒトカゲ');
        expect(player.active.energies.length).toBe(1);
    });

    it('ルミナスエネルギー：すべてのタイプ。ほかの特殊エネルギーがついていれば[C]', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { active: { id: C.pikachu, energies: [ID('ルミナスエネルギー')] } });
        expect(game.energyUnits(player.active)).toEqual(['any']);
        player.active.energies.push({ uid: 'x', id: ID('ダブルターボエネルギー') });
        expect(game.energyUnits(player.active)).toEqual(['colorless', 'colorless', 'colorless']);
    });

    it('リバーサルエネルギー：サイドが相手より多いとき、進化ポケモン（ルールなし）についていれば3個ぶん', () => {
        const { game, me, opp } = midGame();
        const stage1 = find(card => card.kind === 'pokemon' && card.stage === 1 && !card.rule).id;
        const player = arrange(game, me, { active: { id: stage1, energies: [ID('リバーサルエネルギー')] }, prizes: filler(5) });
        arrange(game, opp, { prizes: filler(5) });
        expect(game.energyUnits(player.active)).toEqual(['colorless']);
        player.prizes = filler(6);
        expect(game.energyUnits(player.active)).toEqual(['any', 'any', 'any']);
    });

    it('セラピーエネルギー：ねむり・マヒ・こんらんにならない', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { active: { id: C.pikachu, energies: [ID('セラピーエネルギー')] } });
        game.addCondition(player.active, 'asleep');
        game.addCondition(player.active, 'confused');
        expect(game.hasAnyCondition(player.active)).toBe(false);
        game.addCondition(player.active, 'poisoned');
        expect(game.hasCondition(player.active, 'poisoned')).toBe(true);
    });

    it('メディカルエネルギー：手札からつけたとき、そのポケモンのHPを30回復する', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { hand: [ID('メディカルエネルギー')], active: { id: C.pikachu, damage: 50 } });
        game.applyCommand(me, { type: 'attachEnergy', uid: player.hand[0].uid, target: player.active.id });
        expect(player.active.damage).toBe(20);
    });

    it('いちげきエネルギー：「いちげき」のポケモンにしかつけられない。つけるとワザのダメージ+20', () => {
        const { game, me, opp } = midGame();
        const single = find(card => card.kind === 'pokemon' && card.strike === 'single' && card.stage === 0 && !card.rule).id;
        const player = arrange(game, me, { hand: [ID('いちげきエネルギー')], active: C.pikachu, bench: [single] });
        expect(game.applyCommand(me, { type: 'attachEnergy', uid: player.hand[0].uid, target: player.active.id })).toBe(false);
        expect(game.applyCommand(me, { type: 'attachEnergy', uid: player.hand[0].uid, target: player.bench[0].id })).toBe(true);
        const other = arrange(game, opp, { active: types('darkness') });
        player.active = player.bench.shift();
        expect(game.energyUnits(player.active)).toEqual(['fighting|darkness']);
        expect(hit(game, player, other.active, 30)).toBe(50);
    });

    it('フュージョンエネルギー：「フュージョン」のポケモンは、相手の特性の効果を受けない', () => {
        const { game, me, opp } = midGame();
        const fusion = find(card => card.kind === 'pokemon' && card.strike === 'fusion' && card.stage === 0).id;
        const mine = arrange(game, me, { active: { id: fusion, energies: [ID('フュージョンエネルギー')] } });
        const other = game.players[opp];
        expect(game.withSource({ player: other, kind: 'ability' }, () => game.canAffect(mine.active, 'counters'))).toBe(false);
        expect(game.withSource({ player: other, kind: 'attack' }, () => game.canAffect(mine.active, 'counters'))).toBe(true);
    });
});

describe('「いちげき」「れんげき」のカード', () => {
    it('れんげきの巻物 天の巻：「れんげき」のポケモンが、相手のバトルポケモンのエネルギーの数×50ダメージ追加のワザを使える', () => {
        const { game, me, opp } = midGame();
        const rapid = find(card => card.kind === 'pokemon' && card.strike === 'rapid' && card.stage === 0 && card.hp >= 100 && !card.rule).id;
        const player = arrange(game, me, { active: { id: rapid, energies: [LIGHTNING, LIGHTNING], tool: ID('れんげきの巻物 天の巻') } });
        const big = find(card => card.kind === 'pokemon' && card.stage === 0 && card.hp >= 250).id;
        const other = arrange(game, opp, { active: { id: big, energies: [WATER, WATER] }, bench: [C.charmander] });
        const index = game.attacksOf(player.active).findIndex(attack => attack.name === 'いづなおとし');
        expect(index).toBeGreaterThanOrEqual(0);
        game.applyCommand(me, { type: 'attack', index });
        expect(other.active.damage).toBeGreaterThanOrEqual(110);
        // 「れんげき」でないポケモンには、ワザを与えない
        arrange(game, me, { active: { id: C.pikachu, tool: ID('れんげきの巻物 天の巻') } });
        expect(game.attacksOf(game.players[me].active).map(attack => attack.name)).not.toContain('いづなおとし');
    });

    it('マスタード いちげきのかた：手札がこのカード1枚だけのとき、「いちげき」のたねポケモンをベンチに出して5枚引く', () => {
        const { game, me } = midGame();
        const single = find(card => card.kind === 'pokemon' && card.strike === 'single' && card.stage === 0 && !card.rule).id;
        const player = arrange(game, me, { hand: [ID('マスタード いちげきのかた')], deck: [C.pikachu, single, ...filler(10)], bench: [] });
        expect(play(game, me, 'マスタード いちげきのかた')).toBe(true);
        answer(game, [single]);
        expect(player.bench.length).toBe(1);
        expect(player.hand.length).toBe(5);
    });
});

describe('CPU', () => {
    // CPU が、新しいトレーナーズ・特殊エネルギーを使って、止まらずに決着し、記録から同じ結果を再現できる
    const NEW_NAMES = [
        'ネストボール', 'スーパーボール', 'レベルボール', 'おいしいみずセット', 'ともだちてちょう',
        'シンオウの仲間たち', 'ススキ', 'ペリーラ', 'コルニの気合い', 'ワタル', 'ボスの指令（アカギ）', 'サワロ', '博士の研究（ナナカマド博士）',
        'げんきのハチマキ', 'たべのこし', 'ガチガチバンド', '勇気のおまもり', 'ゴツゴツメット', 'フルフェイスガード',
        'ボウルタウン', 'サイクリングロード', 'ビーチコート', 'テーブルシティ', 'エイチ湖',
        'ダブルターボエネルギー', 'ジェットエネルギー', 'ルミナスエネルギー', 'ラッキーエネルギー'
    ];
    const cardsOf = base => {
        const cards = { ...base };
        NEW_NAMES.forEach(name => { cards[ID(name)] = (cards[ID(name)] ?? 0) + 2; });
        const total = Object.values(cards).reduce((sum, count) => sum + count, 0);
        cards[LIGHTNING] = (cards[LIGHTNING] ?? 0) + Math.max(0, 60 - total);
        return cards;
    };
    const decks = [
        { cards: cardsOf({ [C.pikachu]: 4, [C.raichu]: 3, [C.magnemite]: 4, [C.magneton]: 2, [C.magnezone]: 2, [C.guy]: 2 }) },
        { cards: cardsOf({ [C.charmander]: 4, [C.charmeleon]: 2, [C['mega-charizard-y-ex']]: 3, [C.growlithe]: 4, [C.arcanine]: 2, [C.guy]: 2, [FIRE]: 10 }) }
    ];
    const players = PLAYERS.map(player => ({ ...player, isCPU: true }));
    const options = seed => ({ seed, decks: decks.map(deck => expandDeck(deck)) });

    function playOut(seed) {
        const game = new Game(players, options(seed));
        game.setup();
        let steps = 0;
        while (game.phase !== 'end' && steps < 6000) {
            runCpuStep(game);
            steps++;
        }
        return { game, steps };
    }

    it('止まらずに決着し、記録から同じ結果を再現できる。新しいカードが使われる', () => {
        const played = new Set();
        for (let seed = 1; seed <= 24; seed++) {
            const { game, steps } = playOut(seed);
            expect(steps, `seed ${seed} が止まった`).toBeLessThan(6000);
            expect(game.phase).toBe('end');
            const replayed = Game.replay(players, options(seed), game.commands);
            expect(replayed.winner).toBe(game.winner);
            expect(replayed.logs).toEqual(game.logs);
            game.logs.forEach(entry => {
                const match = entry.text.match(/は(.+)を使った$/);
                if (match) played.add(match[1]);
            });
        }
        const used = NEW_NAMES.filter(name => played.has(name));
        expect(used.length, `使われたのは ${used.join('・')} だけ`).toBeGreaterThanOrEqual(12);
    });
});
