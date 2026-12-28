import { describe, it, expect } from 'vitest';
import { RULES_VERSION } from '../public/js/game.js';
import { chooseEnergyUnits, compileAttackText } from '../public/js/cards/attack-effects.js';
import { ATTACK_OVERRIDES as A } from '../public/js/cards/attack-overrides-a.js';
import { ATTACK_OVERRIDES as B } from '../public/js/cards/attack-overrides-b.js';
import { ATTACK_OVERRIDES as V } from '../public/js/cards/attack-overrides-v.js';
import { ABILITY_EFFECTS as ABILITIES_A } from '../public/js/cards/abilities/abilities-a.js';
import { ABILITY_EFFECTS as ABILITIES_V } from '../public/js/cards/abilities/abilities-v.js';
import { startedGame, arrange, answer, makeCard, C } from './helpers.js';

const FIRE = 'basic-fire-energy';
const LIGHTNING = 'basic-lightning-energy';
const PSYCHIC = 'basic-psychic-energy';
const FILLER = Array(10).fill(C.potion);
const WATER_STAGE1 = 'M1S-022';
const TOOL = 'M-P-049';

// 3ターン目の、手番のプレイヤーの番にする
function midGame(rules) {
    const game = startedGame(1);
    game.rules = rules;
    game.turn = 3;
    game.players.forEach(player => { player.turnsTaken = 2; });
    return { game, me: game.current, opp: 1 - game.current };
}

function context(game, me, opp) {
    const player = game.players[me];
    const opponent = game.players[opp];
    return { game, player, opponent, attacker: player.active, defender: opponent.active, damage: 0, attack: { cost: [], damage: 0 } };
}

const both = (v4, v3) => [[RULES_VERSION, v4], [3, v3]];

describe('細かい文どおりの動き（版4。版3の対局は前のまま）', () => {
    it('「ポケモン」を出す効果は、進化ポケモンも出せる', () => {
        [B['キングドラex/おうのごうれい'], B['ランクルス/サモンゲート'], A['メガマフォクシーex/トリックポータル']].forEach((effect, index) => {
            both(1, 0).forEach(([rules, count]) => {
                const { game, me, opp } = midGame(rules);
                const player = arrange(game, me, { active: { id: C.pikachu }, bench: [], deck: [WATER_STAGE1] });
                if (index === 0) player.discard = player.deck.splice(0, 1);
                game.run(null, () => effect.after(context(game, me, opp)));
                if (game.pendingPrompt) answer(game, [WATER_STAGE1]);
                expect(player.bench.length).toBe(count);
            });
        });
    });

    it('共通の読み替え・ロトコールなどで出す効果も、進化ポケモンを出せる', () => {
        const attack = text => compileAttackText(text);
        [
            [attack('自分の山札から「ランプラー」を3枚まで選び、ベンチに出す。そして山札を切る。'), 'M5-035'],
            [attack('自分の山札から「イッカネズミ（『ポケモンex』をふくむ）」を2枚まで選び、ベンチに出す。そして山札を切る。'), 'SV4M-084']
        ].forEach(([effect, id]) => {
            both(1, 0).forEach(([rules, count]) => {
                const { game, me, opp } = midGame(rules);
                const player = arrange(game, me, { active: { id: C.pikachu }, bench: [], deck: [id] });
                game.run(null, () => effect.after(context(game, me, opp)));
                if (game.pendingPrompt) answer(game, count ? [id] : []);
                expect(player.bench.length).toBe(count);
            });
        });
    });

    it('ハッピープレゼント：手札からつけたときの効果が働く', () => {
        both(20, 0).forEach(([rules, damage]) => {
            const { game, me, opp } = midGame(rules);
            const player = arrange(game, me, { active: { id: C.pikachu }, bench: [], hand: [LIGHTNING], deck: FILLER });
            arrange(game, opp, { hand: [] });
            game.stadium = { inst: makeCard(game, 'SV2P-070'), owner: me };
            game.run(null, () => A['デリバード/ハッピープレゼント'].after(context(game, me, opp)));
            answer(game, [LIGHTNING]);
            expect(player.active.damage).toBe(damage);
        });
    });

    it('かたいからだ・かたいこうら：数はカードの文どおり', () => {
        [['SV3a-072', -30, -20], ['SV2a-202', -30, -20], ['M4-002', -20, -20]].forEach(([id, v4, v3]) => {
            both(v4, v3).forEach(([rules, amount]) => {
                const { game, me, opp } = midGame(rules);
                arrange(game, me, { active: { id: C.pikachu } });
                const other = arrange(game, opp, { active: { id } });
                expect(game.hookSum('damageTaken', { attacker: game.players[me].active }, other.active)).toBe(amount);
            });
        });
    });

    it('エレキダイナモ：「基本エネルギー」の版は、雷でなくてもつけられる', () => {
        both(true, false).forEach(([rules, usable]) => {
            const { game, me } = midGame(rules);
            const player = arrange(game, me, { active: { id: 'SV11B-118' }, bench: [C.pikachu], deck: [FIRE] });
            player.discard = player.deck.splice(0, 1);
            expect(Boolean(ABILITIES_A['エレキダイナモ'].canUse(game, player, player.active))).toBe(usable);
        });
    });

    it('2個ぶんになるエネルギーは、個数で数えて選べる', () => {
        const { game, me } = midGame(RULES_VERSION);
        const player = arrange(game, me, { active: { id: C.pikachu, energies: [PSYCHIC, 'SV10-098'] } });
        const [, rocket] = player.active.energies;
        expect(game.countEnergyOfType(player.active, 'psychic')).toBe(3);
        let chosen = null;
        game.run(null, () => chooseEnergyUnits(game, player.active, { type: 'psychic', count: 2, chooser: player, title: 'test', purpose: 'discard-own-energy', done: list => { chosen = list; } }));
        answer(game, [rocket.id]);
        expect(chosen.length).toBe(1);
    });

    it('かりとりダッシュ：どうぐが2枚ついていれば、両方トラッシュする', () => {
        both(0, 1).forEach(([rules, left]) => {
            const { game, me, opp } = midGame(rules);
            arrange(game, me, { active: { id: C.pikachu } });
            const other = arrange(game, opp, { active: { id: C.pikachu, tool: TOOL } });
            other.active.tool2 = makeCard(game, TOOL);
            game.run(null, () => B['カットロトム/かりとりダッシュ'].before(context(game, me, opp)));
            expect(game.toolsOf(other.active).length).toBe(left);
        });
    });

    it('オニキス：とったサイドを、この番にとった枚数に数える', () => {
        both(1, 0).forEach(([rules, count]) => {
            const { game, me, opp } = midGame(rules);
            const player = arrange(game, me, { active: { id: C.pikachu }, prizes: FILLER });
            game.run(null, () => B['ブラッキーex/オニキス'].after(context(game, me, opp)));
            expect(player.prizesTakenLog?.count ?? 0).toBe(count);
        });
    });

    it('ひのたまフィーバー：トラッシュする枚数を選べる', () => {
        both(80, 200).forEach(([rules, damage]) => {
            const { game, me, opp } = midGame(rules);
            arrange(game, me, { active: { id: C.pikachu }, deck: FILLER });
            const ctx = context(game, me, opp);
            game.run(null, () => V['バオッキーVSTAR/ひのたまフィーバー'].before(ctx));
            answer(game, true);
            if (game.pendingPrompt) answer(game, [1]);
            expect(ctx.damage).toBe(damage);
        });
    });

    it('まじょのりょういき：2個は、別々のポケモンから1個ずつ選べる', () => {
        both(20, 10).forEach(([rules, damage]) => {
            const { game, me, opp } = midGame(rules);
            const player = arrange(game, me, { active: { id: C.pikachu, damage: 10 }, bench: [{ id: C.pikachu, damage: 10 }] });
            const other = arrange(game, opp, { active: { id: 'SV8a-217' }, bench: [] });
            game.run(null, () => ABILITIES_V['まじょのりょういき'].use(game, player));
            answer(game, [player.active]);
            if (game.pendingPrompt) answer(game, [player.bench[0]]);
            expect(other.active.damage).toBe(damage);
        });
    });
});
