// 文から作る特性（abilities-extra.js）。書き方ごとに、文のとおりに働くことを確かめる
import { describe, expect, it } from 'vitest';
import { runCpuStep } from '../public/js/cpu-player.js';
import { CARDS } from '../public/js/card-data.js';
import { arrange, C, makeCard, startedGame } from './helpers.js';

const WATER = 'basic-water-energy';
const METAL = 'basic-metal-energy';
const PSYCHIC = 'basic-psychic-energy';

// 相手や味方に置くカード
const DRAGON = 'M1S-050';        // ラティオス（ドラゴン）
const FIRE = 'M1L-012';          // ドンメル（炎）
const GRASS = 'M-P-001';         // チコリータ（草のたね。特性なし）
const COLORLESS = 'M1L-054';     // ミルタンク（無のたね。特性なし）
const LIGHTNING = 'M1S-027';     // コイル（雷のたね）
const POKEMON_V = 'S10a-078';    // ヒスイ マルマインV（たねのポケモンV）
const VSTAR = 'S10a-090';        // ジバコイルVSTAR
const VMAX = 'S10D-081';         // カイリキーVMAX
const SINGLE_STRIKE = 'S5I-010'; // いちげきのポカブ
const RAPID_STRIKE_V = 'S5R-074'; // れんげきのエンペルトV（特性あり）
const V_WITH_ABILITY = 'S10a-088'; // ラブトロスV（たね。特性あり）
const HITTER_V = 'S10P-073';     // バサギリV（効果のないワザを持つたねのポケモンV）
const MAROWAK = 'S5R-041';       // ガラガラ
const SWIMMER = 'S11-021';       // ワザ「きままにおよぐ」を持つジュゴン
const CLEFAIRY = 'M3-086';       // ピッピ
const HEAVY = 'SV2a-202';        // にげるエネルギーが2個より多いポケモン
const SPECIAL_ENERGY = 'M3-078'; // グロウ草エネルギー
const STADIUM = 'M1L-063';       // 危ない廃墟
const ANCIENT_TOOL = 'SV5K-065'; // ブーストエナジー 古代
const [REGIROCK, REGICE, REGISTEEL, REGIELEKI, REGIDRAGO] = ['S10P-036', 'MC-191', 'MC-498', 'S10D-022', 'S10P-051'];

// 特性を持つカードをためす対局。自分も相手も、手札・トラッシュ・ロストゾーンは空で、山札は水エネルギー10枚
function battle(active, { bench = [], opponent = COLORLESS, opponentBench = [] } = {}) {
    const game = startedGame(1);
    game.turn = 4;
    game.players.forEach(player => { player.turnsTaken = 2; });
    const me = game.current;
    const field = () => ({ hand: [], deck: Array(10).fill(WATER), prizes: Array(6).fill(WATER) });
    const player = arrange(game, me, { active, bench, ...field() });
    const rival = arrange(game, 1 - me, { active: opponent, bench: opponentBench, ...field() });
    [player, rival].forEach(side => {
        side.discard = [];
        side.lostZone = [];
    });
    return { game, me, player, rival };
}

const cards = (game, ids) => ids.map(id => makeCard(game, id));

// 選択待ちがなくなるまで、CPU に答えさせる
function answerByCpu(game) {
    game.players.forEach(player => { player.isCPU = true; });
    for (let step = 0; game.pendingPrompt && step < 40; step++) runCpuStep(game);
}

// そのポケモンの特性を使う。使える条件を満たさないときは false
function useAbility(game, player, pokemon) {
    const card = game.topCard(pokemon);
    const { ability } = card;
    if (ability.canUse && !ability.canUse(game, player, pokemon)) return false;
    game.run(null, () => game.withSource({ player, kind: 'ability', card, pokemon }, () => ability.use(game, player, pokemon)));
    answerByCpu(game);
    return true;
}

// attacker のワザを target が受けるときの、特性による増減と無効
const damageTaken = (game, attacker, target) => game.hookSum('damageTaken', { attacker }, target);
const damageDealt = (game, attacker, target) => game.hookSum('damageDealt', { attacker }, target);
const isPrevented = (game, attacker, target) => Boolean(game.hookAny('preventDamage', { attacker }, target));
const canNotAttack = (game, player, pokemon) => Boolean(game.hookAny('blockAttack', player, pokemon, {}));
const attackCost = (game, pokemon, cost) => game.attackCost(pokemon, { cost });
const extraHp = (game, pokemon) => game.maxHp(pokemon) - game.topCard(pokemon).hp;

describe('文から作る特性：いるだけで働く', () => {
    it('相手のドラゴンポケモンから受けるダメージは「-30」', () => {
        const dragon = battle('S10a-020', { opponent: DRAGON });
        expect(damageTaken(dragon.game, dragon.rival.active, dragon.player.active)).toBe(-30);

        const fire = battle('S10a-020', { opponent: FIRE });
        expect(damageTaken(fire.game, fire.rival.active, fire.player.active)).toBe(0);
    });

    it('鋼エネルギーがついている自分のたねポケモンは、ポケモンVからダメージを受けない', () => {
        const { game, player, rival } = battle('S10a-055', { bench: [{ id: GRASS, energies: [METAL] }, GRASS], opponent: POKEMON_V });
        expect(isPrevented(game, rival.active, player.bench[0])).toBe(true);
        expect(isPrevented(game, rival.active, player.bench[1])).toBe(false);
    });

    it('自分の草ポケモン（コロトックをのぞく）の最大HPは「40」大きくなる', () => {
        const { game, player } = battle('S10P-005', { bench: [GRASS, FIRE, 'S10P-005'] });
        expect(extraHp(game, player.bench[0])).toBe(40);
        expect(extraHp(game, player.bench[1])).toBe(0);
        expect(extraHp(game, player.active)).toBe(0);
    });

    it('ベンチにいるかぎり、自分のバトルポケモンのにげるエネルギーは2個少ない', () => {
        const { game, player } = battle(HEAVY, { bench: ['S10P-043'] });
        expect(game.retreatCost(player.active)).toBe(CARDS[HEAVY].retreat - 2);
    });

    it('自分のポケモンがポケモンVから受けるダメージは「-30」', () => {
        const fromV = battle('S10P-047', { bench: [GRASS], opponent: POKEMON_V });
        expect(damageTaken(fromV.game, fromV.rival.active, fromV.player.bench[0])).toBe(-30);

        const fromNormal = battle('S10P-047');
        expect(damageTaken(fromNormal.game, fromNormal.rival.active, fromNormal.player.active)).toBe(0);
    });

    it('相手の炎ポケモンからダメージを受けない', () => {
        const fire = battle('S10P-049', { opponent: FIRE });
        expect(isPrevented(fire.game, fire.rival.active, fire.player.active)).toBe(true);

        const dragon = battle('S10P-049', { opponent: DRAGON });
        expect(isPrevented(dragon.game, dragon.rival.active, dragon.player.active)).toBe(false);
    });

    it('ロストゾーンのカードが4枚以上なら、ワザのエネルギーがいらない', () => {
        const { game, player } = battle('S11-033');
        expect(attackCost(game, player.active, ['water', 'colorless'])).toHaveLength(2);
        player.lostZone = cards(game, [WATER, WATER, WATER, WATER]);
        expect(attackCost(game, player.active, ['water', 'colorless'])).toHaveLength(0);
    });

    it('相手のポケモンVSTARのワザのエネルギーは1個多い（2匹いても重ならない）', () => {
        const vstar = battle('S12-007', { bench: ['S12-007'], opponent: VSTAR });
        expect(attackCost(vstar.game, vstar.rival.active, ['water'])).toHaveLength(2);

        const v = battle('S12-007', { opponent: POKEMON_V });
        expect(attackCost(v.game, v.rival.active, ['water'])).toHaveLength(1);
    });

    it('ベンチにいるかぎり、ワザのダメージを受けない', () => {
        const { game, player, rival } = battle('S12-037', { bench: ['S12-037'] });
        expect(isPrevented(game, rival.active, player.active)).toBe(false);
        expect(isPrevented(game, rival.active, player.bench[0])).toBe(true);
    });

    it('相手の草ポケモンへのダメージは「+60」', () => {
        const grass = battle('S5R-059', { opponent: GRASS });
        expect(damageDealt(grass.game, grass.player.active, grass.rival.active)).toBe(60);

        const fire = battle('S5R-059', { opponent: FIRE });
        expect(damageDealt(fire.game, fire.player.active, fire.rival.active)).toBe(0);
    });

    it('自分の「いちげき」のポケモン（ユキノオーをのぞく）の最大HPは「50」大きくなる', () => {
        const { game, player } = battle('S6H-002', { bench: [SINGLE_STRIKE, GRASS] });
        expect(extraHp(game, player.bench[0])).toBe(50);
        expect(extraHp(game, player.bench[1])).toBe(0);
        expect(extraHp(game, player.active)).toBe(0);
    });

    it('トラッシュのスタジアムが8枚以上なら、ワザのエネルギーがいらない', () => {
        const { game, player } = battle('S6H-019');
        expect(attackCost(game, player.active, ['water'])).toHaveLength(1);
        player.discard = cards(game, Array(8).fill(STADIUM));
        expect(attackCost(game, player.active, ['water'])).toHaveLength(0);
    });

    it('相手のどくのポケモンのにげるエネルギーは1個多い', () => {
        const { game, rival } = battle('S9-061', { opponent: HEAVY });
        expect(game.retreatCost(rival.active)).toBe(CARDS[HEAVY].retreat);
        rival.active.poisoned = true;
        expect(game.retreatCost(rival.active)).toBe(CARDS[HEAVY].retreat + 1);
    });

    it('相手の「いちげき」のポケモンのワザは、無色エネルギー1個ぶん多い', () => {
        const { game, rival } = battle('S8-024', { opponent: SINGLE_STRIKE });
        expect(attackCost(game, rival.active, ['water'])).toEqual(['water', 'colorless']);
    });

    it('相手の「れんげき」のポケモンの特性はなくなる', () => {
        const { game, rival } = battle('S8-025', { opponent: RAPID_STRIKE_V });
        expect(game.abilitySuppressed(rival.active)).toBe(true);
    });

    it('自分の「れんげき」のポケモンは、相手のベンチのポケモンVへのダメージが「+30」（2匹いても重ならない）', () => {
        const { game, player, rival } = battle('S8b-203', { bench: [RAPID_STRIKE_V, 'S8b-203'], opponentBench: [POKEMON_V] });
        expect(damageDealt(game, player.bench[0], rival.bench[0])).toBe(30);
        expect(damageDealt(game, player.bench[0], rival.active)).toBe(0);
    });

    it('自分の場が全員「フュージョン」なら、相手のポケモンVMAXの最大HPは「30」小さくなる', () => {
        const fusionOnly = battle('S8-037', { opponent: VMAX });
        expect(extraHp(fusionOnly.game, fusionOnly.rival.active)).toBe(-30);

        const mixed = battle('S8-037', { bench: [GRASS], opponent: VMAX });
        expect(extraHp(mixed.game, mixed.rival.active)).toBe(0);
    });

    it('相手の場にポケモンVMAXがいれば、ワザのエネルギーは無色3個ぶん少ない', () => {
        const { game, player } = battle('S9a-050', { opponent: VMAX });
        const cost = ['water', 'colorless', 'colorless', 'colorless', 'colorless'];
        expect(attackCost(game, player.active, cost)).toEqual(['water', 'colorless']);
    });

    it('相手のポケモンVからダメージを受けない', () => {
        const fromV = battle('S9a-058', { opponent: POKEMON_V });
        expect(isPrevented(fromV.game, fromV.rival.active, fromV.player.active)).toBe(true);

        const fromNormal = battle('S9a-058');
        expect(isPrevented(fromNormal.game, fromNormal.rival.active, fromNormal.player.active)).toBe(false);
    });

    it('ベンチにいて、自分のたねポケモンのダメージを「+30」', () => {
        const { game, player, rival } = battle(GRASS, { bench: ['SV1S-058'] });
        expect(damageDealt(game, player.active, rival.active)).toBe(30);
    });

    it('ベンチにいて、自分のガラガラのダメージを「+30」', () => {
        const { game, player, rival } = battle(MAROWAK, { bench: ['SV2a-104'] });
        expect(damageDealt(game, player.active, rival.active)).toBe(30);
    });

    it('自分のたねポケモンが受けるダメージは「-20」（進化ポケモンは減らない）', () => {
        const { game, player, rival } = battle('S9-071', { bench: [GRASS, 'M1S-022'] });
        expect(damageTaken(game, rival.active, player.bench[0])).toBe(-20);
        expect(damageTaken(game, rival.active, player.bench[1])).toBe(0);
    });

    it('相手とついているエネルギーの数が同じなら、ダメージを受けない', () => {
        const { game, player, rival } = battle({ id: 'SV2a-179', energies: [WATER] }, { opponent: { id: COLORLESS, energies: [WATER] } });
        expect(isPrevented(game, rival.active, player.active)).toBe(true);
        rival.active.energies = [];
        expect(isPrevented(game, rival.active, player.active)).toBe(false);
    });

    it('HPがまんたんなら、受けるダメージは「-80」', () => {
        const { game, player, rival } = battle('SV4K-079');
        expect(damageTaken(game, rival.active, player.active)).toBe(-80);
        player.active.damage = 10;
        expect(damageTaken(game, rival.active, player.active)).toBe(0);
    });

    it('残りHPが「40」以下の相手のポケモンは、ワザが使えない', () => {
        const { game, rival } = battle('SV4M-019');
        expect(canNotAttack(game, rival, rival.active)).toBe(false);
        rival.active.damage = game.maxHp(rival.active) - 40;
        expect(canNotAttack(game, rival, rival.active)).toBe(true);
    });

    it('スタジアムが出ていると、ワザが使えない', () => {
        const { game, player } = battle('S7D-052');
        expect(canNotAttack(game, player, player.active)).toBe(false);
        game.stadium = { inst: makeCard(game, STADIUM), owner: 0 };
        expect(canNotAttack(game, player, player.active)).toBe(true);
    });

    it('後攻の最初の番は、出したばかりでも進化できる', () => {
        const { game, player } = battle('SV2a-021');
        const early = () => Boolean(game.hookAny('allowEarlyEvolve', player, player.active, {}));
        expect(early()).toBe(false);
        game.turn = 2;
        expect(early()).toBe(true);
    });

    it('おたがいのたねのポケモンVの特性はなくなる', () => {
        const { game, rival } = battle('SV2D-028', { opponent: V_WITH_ABILITY });
        expect(game.abilitySuppressed(rival.active)).toBe(true);
    });

    it('ダメージを受けるとき、コインがオモテなら受けない', () => {
        const { game, player, rival } = battle('M4-117');
        const prevented = Array.from({ length: 40 }, () => isPrevented(game, rival.active, player.active)).filter(Boolean).length;
        expect(prevented).toBeGreaterThan(5);
        expect(prevented).toBeLessThan(35);
    });

    it('こんらんのときだけ、コインでダメージを受けない', () => {
        const { game, player, rival } = battle('SV4K-058');
        const count = () => Array.from({ length: 40 }, () => isPrevented(game, rival.active, player.active)).filter(Boolean).length;
        expect(count()).toBe(0);
        player.active.rotation = 'confused';
        const confused = count();
        expect(confused).toBeGreaterThan(5);
        expect(confused).toBeLessThan(35);
    });

    it('ポケモンVのワザできぜつしても、相手はサイドをとれない', () => {
        // attacker のワザで、残りHP10の S11-012 をきぜつさせて、とったサイドの枚数を返す
        const prizesTaken = attacker => {
            const { game, me, player } = battle(attacker, { opponent: { id: 'S11-012', damage: CARDS['S11-012'].hp - 10 }, opponentBench: [COLORLESS] });
            const energyIds = CARDS[attacker].attacks[0].cost.map(type => `basic-${type === 'colorless' ? 'water' : type}-energy`);
            player.active.energies = cards(game, energyIds);
            game.applyCommand(me, { type: 'attack', index: 0 });
            expect(game.players[1 - me].discard.map(inst => inst.id)).toContain('S11-012');
            return 6 - player.prizes.length;
        };
        expect(prizesTaken(HITTER_V)).toBe(0);
        expect(prizesTaken(GRASS)).toBe(1);
    });
});

describe('文から作る特性：番に使う・出したときに使う', () => {
    it('手札が6枚になるように引く', () => {
        const { game, player } = battle('S10a-006');
        player.hand = cards(game, [WATER]);
        useAbility(game, player, player.active);
        expect(player.hand).toHaveLength(6);
    });

    it('手札が5枚になるように引く', () => {
        const { game, player } = battle('S9-082');
        useAbility(game, player, player.active);
        expect(player.hand).toHaveLength(5);
    });

    it('りゅうのひほうは、手札が4枚になるように引く', () => {
        const { game, player } = battle('S10P-051');
        useAbility(game, player, player.active);
        expect(player.hand).toHaveLength(4);
    });

    it('山札の上から6枚を見て、鋼エネルギーを好きなだけつける', () => {
        const { game, player } = battle('S10D-046');
        player.deck = cards(game, [METAL, METAL, WATER, WATER, WATER, WATER, METAL]);
        useAbility(game, player, player.active);
        expect(player.active.energies).toHaveLength(2);
        expect(player.deck).toHaveLength(5);
    });

    it('山札の上から3枚を見て、基本エネルギーを好きなだけつける', () => {
        const { game, player } = battle('SV2a-044');
        useAbility(game, player, player.active);
        expect(player.active.energies).toHaveLength(3);
        expect(player.deck).toHaveLength(7);
    });

    it('レジの5匹がそろうと、トラッシュのエネルギーを3枚まで1匹につける', () => {
        const { game, player } = battle(REGIROCK, { bench: ['S10D-054', REGICE, REGISTEEL, REGIELEKI, REGIDRAGO] });
        player.discard = cards(game, [WATER, WATER, WATER, WATER]);
        expect(useAbility(game, player, player.bench[0])).toBe(true);
        expect(player.discard).toHaveLength(1);
    });

    it('手札の水エネルギーを、「きままにおよぐ」のポケモンにつける', () => {
        const { game, player } = battle('S11-027', { bench: [SWIMMER] });
        player.hand = cards(game, [WATER]);
        useAbility(game, player, player.active);
        expect(player.bench[0].energies).toHaveLength(1);
    });

    it('ベンチの「ピッピ」全員に、山札から超エネルギーを1枚ずつつける', () => {
        const { game, player } = battle('S10a-019', { bench: [CLEFAIRY, CLEFAIRY] });
        player.deck = cards(game, Array(5).fill(PSYCHIC));
        useAbility(game, player, player.active);
        expect(player.bench.map(pokemon => pokemon.energies.length)).toEqual([1, 1]);
    });

    it('山札の特殊エネルギーを1匹につける', () => {
        const { game, player } = battle('S12-083');
        player.deck = cards(game, [SPECIAL_ENERGY, SPECIAL_ENERGY, WATER]);
        useAbility(game, player, player.active);
        expect(player.active.energies.map(inst => inst.id)).toContain(SPECIAL_ENERGY);
        expect(player.deck.map(inst => inst.id)).toContain(WATER);
    });

    it('山札の上を見て、グッズを1枚手札に加える', () => {
        const { game, player } = battle('S12a-183');
        player.deck = cards(game, [C.potion, WATER, WATER]);
        useAbility(game, player, player.active);
        expect(player.hand.map(inst => inst.id)).toEqual([C.potion]);
        expect(player.deck).toHaveLength(2);
    });

    it('山札の「れんげき」のカードを手札に加える', () => {
        const { game, player } = battle('S5R-089');
        player.deck = cards(game, [RAPID_STRIKE_V, WATER]);
        useAbility(game, player, player.active);
        expect(player.hand.map(inst => inst.id)).toEqual([RAPID_STRIKE_V]);
    });

    it('山札の草ポケモンを手札に加える', () => {
        const { game, player } = battle('S9-007');
        player.deck = cards(game, [FIRE, GRASS]);
        useAbility(game, player, player.active);
        expect(player.hand.map(inst => inst.id)).toEqual([GRASS]);
    });

    it('山札の雷のたねポケモンを2枚まで、ベンチに出す', () => {
        const { game, player } = battle('SV4a-358');
        player.deck = cards(game, [LIGHTNING, LIGHTNING, FIRE]);
        useAbility(game, player, player.active);
        expect(player.bench.map(pokemon => game.topCard(pokemon).id)).toEqual([LIGHTNING, LIGHTNING]);
    });

    it('手札にあるとき、自分を山札の下にもどして1枚引く', () => {
        const { game, player } = battle(GRASS);
        player.hand = cards(game, ['S8-027']);
        game.run(null, () => CARDS['S8-027'].ability.use(game, player, player.hand[0]));
        expect(player.hand.map(inst => inst.id)).toEqual([WATER]);
        expect(player.deck.at(-1).id).toBe('S8-027');
    });

    it('スタジアムが出ていれば、相手のバトルポケモンをどくにする', () => {
        const { game, player, rival } = battle('SV1a-054');
        game.stadium = { inst: makeCard(game, STADIUM), owner: 0 };
        useAbility(game, player, player.active);
        expect(rival.active.poisoned).toBe(true);
    });

    it('「ブーストエナジー 古代」がついていれば、おたがいをどくにする（自分はどうぐで防ぐ）', () => {
        const { game, player, rival } = battle({ id: 'SV4K-077', tool: ANCIENT_TOOL });
        useAbility(game, player, player.active);
        expect(rival.active.poisoned).toBe(true);
        expect(player.active.poisoned).toBe(false);
    });

    it('バトル場の進化ポケモンのHPを「20」回復する', () => {
        const { game, player } = battle({ id: 'M1S-022', damage: 50 }, { bench: ['SV1a-016'] });
        useAbility(game, player, player.bench[0]);
        expect(player.active.damage).toBe(30);
    });

    it('バトルポケモンの特殊状態を回復する', () => {
        const { game, player } = battle('SV1V-060');
        player.active.poisoned = true;
        useAbility(game, player, player.active);
        expect(player.active.poisoned).toBe(false);
    });

    it('出ているスタジアムをトラッシュする', () => {
        const { game, me, player } = battle('S7D-016');
        game.stadium = { inst: makeCard(game, STADIUM), owner: 1 - me };
        useAbility(game, player, player.active);
        expect(game.stadium).toBeNull();
    });

    it('この番、自分のたねポケモンのダメージは「+100」', () => {
        const { game, player, rival } = battle('S7D-004', { bench: [GRASS] });
        useAbility(game, player, player.active);
        expect(damageDealt(game, player.bench[0], rival.active)).toBe(100);
        expect(damageDealt(game, rival.active, player.active)).toBe(0);
    });

    it('コインがオモテなら、相手のバトルポケモンをマヒにする', () => {
        const { game, player, rival } = battle('S11-040');
        let paralyzed = 0;
        for (let turn = 0; turn < 20; turn++) {
            useAbility(game, player, player.active);
            if (rival.active.rotation === 'paralyzed') paralyzed++;
            rival.active.rotation = null;
        }
        expect(paralyzed).toBeGreaterThan(2);
        expect(paralyzed).toBeLessThan(18);
    });

    it('ベンチでエネルギーをつけたとき、バトルポケモンと入れ替わる', () => {
        const { game, player } = battle(COLORLESS, { bench: ['SV3a-070'] });
        const meteor = player.bench[0];
        const energy = makeCard(game, WATER);
        meteor.energies.push(energy);
        game.run(null, () => game.hookAll('onAttachEnergy', player, meteor, energy));
        answerByCpu(game);
        expect(player.active).toBe(meteor);
    });

    it('自分の場のエネルギーを、このポケモンにつけ替える', () => {
        const { game, player } = battle('SV4M-069', { bench: [{ id: GRASS, energies: [WATER, WATER] }] });
        useAbility(game, player, player.active);
        expect(player.active.energies).toHaveLength(2);
        expect(player.bench[0].energies).toHaveLength(0);
    });
});
