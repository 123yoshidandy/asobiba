import { describe, it, expect } from 'vitest';
import { startedGame, arrange, answer, makeCard } from './helpers.js';
import { CARDS } from '../public/js/card-data.js';
import { runCpuStep } from '../public/js/cpu-player.js';

// 版5：カードの文との照合で見つかった直し（文から読み替えるワザ）

const usable = Object.values(CARDS).filter(card => card.supported);
const byName = name => usable.find(card => card.name === name).id;
const energy = type => usable.find(card => card.kind === 'energy' && card.basic && card.energyType === type).id;

function setup(cardId, attackName, { type = 'water', opponent = byName('カビゴン'), bench = [byName('カビゴン')], tool, rules } = {}) {
    const game = startedGame(1);
    if (rules) game.rules = rules;
    const me = game.players[game.current];
    const op = game.players[1 - game.current];
    game.turn += 4;
    game.players.forEach(player => { player.turnsTaken = 3; });
    arrange(game, me.id, { active: { id: cardId, energies: Array(5).fill(energy(type)), tool }, bench });
    arrange(game, op.id, { active: opponent, bench: [byName('カビゴン')] });
    const index = CARDS[cardId].attacks.findIndex(attack => attack.name === attackName);
    const use = () => game.applyCommand(me.id, { type: 'attack', index });
    return { game, me, op, use, attack: CARDS[cardId].attacks[index] };
}

describe('版5の直し', () => {
    it('どうぐの名前は空白をのぞいて比べる：少ないエネルギーで使える', () => {
        const tool = usable.find(card => card.name.replace(/\s/g, '') === 'ブーストエナジー未来').id;
        [[4, 5], [5, 3]].forEach(([rules, cost]) => {
            const { game, me, attack } = setup('SV4M-078', 'バリオンビーム', { tool, rules });
            expect(game.attackCost(me.active, attack).length).toBe(cost);
        });
    });

    it('特殊状態の回復は、ワザの効果を消さない', () => {
        const { game, me, use } = setup('SV-P-068', 'アロマウインド', { type: 'grass' });
        me.active.poisoned = true;
        game.addEffect(me.active, 'noWeakness', game.turn + 5);
        use();
        expect(me.active.poisoned).toBe(false);
        expect(me.active.effects.length).toBe(1);
    });

    it('「エネルギー」は特殊エネルギーも選べて、選んでつけても「手札からつけた」効果が働く', () => {
        const special = byName('バブル水エネルギー');
        const { game, me, use } = setup('SV3-091', 'おうえん');
        me.hand = [makeCard(game, special)];
        let attached = 0;
        game.addPlayerEffect(me, 'watch', game.turn, { hooks: { onAttachEnergy: () => { attached++; } } });
        use();
        answer(game, [me.hand[0].uid]);
        answer(game, [me.bench[0]]);
        expect(me.bench[0].energies.map(inst => inst.id)).toEqual([special]);
        expect(attached).toBe(1);
    });

    it('タイプの指定は、そのタイプになる特殊エネルギーも選べる', () => {
        const card = usable.find(item => item.name === 'ガーディ' && item.attacks.some(attack => attack.name === 'じょうはつ'));
        const { game, op, use } = setup(card.id, 'じょうはつ', { type: 'fire', opponent: { id: byName('カビゴン'), energies: [byName('バブル水エネルギー')] } });
        use();
        expect(op.active.energies.length).toBe(0);
        expect(game.logs.length).toBeGreaterThan(0);
    });

    it('自分のポケモン全員へのダメージを、ベンチのテラスタルは受けない', () => {
        const { me, use } = setup('S6H-050', 'ちきゅうわり', { type: 'metal', bench: [byName('ミライドンex')] });
        use();
        expect(me.bench[0].damage).toBe(0);
        expect(me.active.damage).toBe(30);
    });

    it('「ポケモンV」には、V-UNION も入る', () => {
        const union = usable.find(card => card.rule === 'vunion').id;
        const { game, op, use } = setup('S10P-019', 'ブリザードバインド', { opponent: union });
        const target = op.active;
        use();
        expect(game.hasEffect(target, 'cannotAttack')).toBe(true);
    });
});

// 版5：エネルギーの「個」「数」は、札の枚数ではなく何個ぶんかで数える（ダブルターボエネルギーは1枚で2個）
describe('版5の直し：エネルギーの個数', () => {
    const double = byName('ダブルターボエネルギー');
    const basics = (type, n) => Array(n).fill(energy(type));
    const byAttack = name => usable.find(card => card.attacks?.some(attack => attack.name === name)).id;

    function board(cardId, energies, { bench = [byName('カビゴン')], opponent = [], rules = 5, hand, damage } = {}) {
        const game = startedGame(1);
        game.rules = rules;
        const me = game.players[game.current];
        const op = game.players[1 - game.current];
        game.turn += 4;
        game.players.forEach(player => { player.turnsTaken = 3; });
        arrange(game, me.id, { active: { id: cardId, energies, damage }, bench, hand });
        arrange(game, op.id, { active: { id: byName('カビゴン'), energies: opponent }, bench: [byName('カビゴン')] });
        const use = name => game.applyCommand(me.id, { type: 'attack', index: CARDS[cardId].attacks.findIndex(attack => attack.name === name) });
        const play = () => game.applyCommand(me.id, { type: 'playTrainer', uid: me.hand[0].uid });
        return { game, me, op, use, play, active: me.active, foe: op.active };
    }
    const ids = pokemon => pokemon.energies.map(inst => inst.id).sort();
    const pickId = (game, id) => game.pendingPrompt.cards.find(inst => inst.id === id).uid;

    it('数ぶんコインは、個数ぶん投げる', () => {
        [[4, 2], [5, 3]].forEach(([rules, times]) => {
            const { game, use } = board('SV3-003', [double, energy('grass')], { rules });
            let flips = 0;
            const flip = game.flipCoin.bind(game);
            game.flipCoin = () => { flips++; return flip(); };
            use('パワフルダンス');
            expect(flips).toBe(times);
        });
    });

    it('「N個トラッシュ」は、2個ぶんの札1枚で2個になる（版4までは札を2枚）', () => {
        const old = board('S9-080', [double, ...basics('water', 3)], { rules: 4 });
        old.use('スピニングバード');
        expect(old.game.pendingPrompt.min).toBe(2);
        const { game, use, active } = board('S9-080', [double, ...basics('water', 3)]);
        use('スピニングバード');
        answer(game, [pickId(game, double)]);
        expect(ids(active)).toEqual(basics('water', 3));
    });

    it('相手のエネルギーを「2個」もどすときも、個数で数える', () => {
        const { game, use, foe } = board('SV5M-059', basics('water', 3), { opponent: [double, ...basics('water', 2)] });
        use('リバースウインド');
        answer(game, true);
        answer(game, [pickId(game, double)]);
        expect(ids(foe)).toEqual(basics('water', 2));
    });

    it('「ダメージの数×」は個数で数える', () => {
        const card = usable.find(item => item.attacks?.some(attack => /^このポケモンについているエネルギーの数×\d+ダメージ追加。$/.test(attack.text ?? '')));
        const attack = card.attacks.find(item => /エネルギーの数×\d+ダメージ追加/.test(item.text ?? ''));
        const [before, after] = [4, 5].map(rules => {
            const { use, foe } = board(card.id, [double, ...basics('water', 3)], { rules });
            use(attack.name);
            return foe.damage;
        });
        expect(after).toBeGreaterThan(before);
    });

    it('「数ぶんまで」ベンチに出す数も、個数で数える', () => {
        const { game, use } = board('S5R-038', [double]);
        let asked = 0;
        const original = game.benchFromDeck.bind(game);
        game.benchFromDeck = (player, filter, max, ...rest) => { asked = max; return original(player, filter, max, ...rest); };
        use('エボルコントロール');
        expect(asked).toBe(2);
    });

    it('つけ替える「2個」は、2個ぶんの札1枚でよい', () => {
        const { game, me, use, active } = board('SV4K-076', [double, ...basics('darkness', 2)]);
        use('エネしゃりん');
        answer(game, [pickId(game, double)]);
        expect(ids(active)).toEqual(basics('darkness', 2));
        expect(me.bench[0].energies.map(inst => inst.id)).toEqual([double]);
    });

    it('場のポケモンから「3個」選ぶときも、個数で数える', () => {
        const { game, me, use } = board('SV4M-081', basics('lightning', 5), { bench: [{ id: byName('カビゴン'), energies: [double, energy('water')] }] });
        use('ガイアパンク');
        answer(game, [pickId(game, double)]);
        answer(game, [pickId(game, energy('water'))]);
        expect(me.bench[0].energies.length).toBe(0);
    });

    it('ロストゾーンに置く「2個」も、個数で数える', () => {
        const { game, me, use, active } = board('S11-125', [double, energy('grass'), energy('psychic')]);
        use('ロストインパクト');
        answer(game, [pickId(game, double)]);
        expect(active.energies.length).toBe(2);
        expect(me.lostZone.map(inst => inst.id)).toEqual([double]);
    });

    it('「3個トラッシュ」して相手を選ぶワザも、個数で数える', () => {
        const { game, use, active } = board('MC-766', [double, ...basics('fire', 2)]);
        use('プロージョンY');
        answer(game, [pickId(game, double)]); // 残りの1個は、同じ札なので自動
        expect(ids(active)).toEqual([energy('fire')]);
    });

    it('のぞむなら「2個」トラッシュしてマヒ：2個ぶんの札1枚でよい', () => {
        const { game, use, active } = board('SV2D-025', [...basics('lightning', 2), double]);
        use('パラライズボール');
        answer(game, true);
        answer(game, [pickId(game, double)]);
        expect(ids(active)).toEqual(basics('lightning', 2));
    });

    it('「3個以上ついている」も個数で見る', () => {
        const card = byName('ジャンボアイス');
        [[4, false], [5, true]].forEach(([rules, usableNow]) => {
            const { play } = board(byName('カビゴン'), [double, energy('water')], { rules, hand: [card], damage: 90 });
            expect(play()).toBe(usableNow);
        });
    });

    it('「2個まで」つけ替える：2個ぶんの札を選んだら、それで終わり', () => {
        const { game, me, play } = board(byName('カビゴン'), [], { bench: [{ id: byName('カビゴン'), energies: [energy('water'), double] }], hand: [byName('Nの筋書き')] });
        play();
        answer(game, [pickId(game, double)]);
        expect(game.pendingPrompt).toBeNull();
        expect(me.active.energies.map(inst => inst.id)).toEqual([double]);
        expect(me.bench[0].energies.map(inst => inst.id)).toEqual([energy('water')]);
    });

    it('CPU の答えでも、個数ぶんだけがトラッシュされる', () => {
        const { game, me, use, active } = board('S9-080', [double, energy('water'), energy('water'), energy('water')]);
        me.isCPU = true;
        use('スピニングバード');
        for (let i = 0; i < 5 && game.pendingPrompt?.player === me; i++) runCpuStep(game);
        expect(active.energies.length).toBe(2);
        expect(game.energyTotal(active)).toBe(3);
    });
});
