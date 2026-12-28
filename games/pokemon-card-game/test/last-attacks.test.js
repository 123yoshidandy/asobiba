import { describe, it, expect } from 'vitest';
import { startedGame, arrange, answer, makeCard } from './helpers.js';
import { CARDS } from '../public/js/card-data.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand } from '../public/js/cpu-player.js';

// 特別な仕組みがいるワザ

const usable = Object.values(CARDS).filter(card => card.supported);
const byName = name => usable.find(card => card.name === name).id;
const energy = type => usable.find(card => card.kind === 'energy' && card.basic && card.energyType === type).id;
const BIG = byName('カビゴン');

function setup(id, { theirs = BIG, bench = [BIG], opBench = [BIG], type = 'colorless' } = {}) {
    const game = startedGame(1);
    const me = game.players[game.current];
    const op = game.players[1 - game.current];
    game.turn += 4;
    game.players.forEach(player => { player.turnsTaken = 3; });
    const needed = CARDS[id].attacks.flatMap(attack => attack.cost).filter(item => item !== 'colorless');
    const energies = [...needed, ...Array(3).fill(needed[0] ?? 'water')].map(energy);
    arrange(game, me.id, { active: { id, energies }, bench });
    arrange(game, op.id, { active: theirs, bench: opBench });
    const use = (name, pokemon) => {
        const index = game.attacksOf(pokemon ?? me.active).findIndex(attack => attack.name === name);
        return game.applyCommand(me.id, { type: 'attack', index, ...(pokemon ? { pokemon: pokemon.id } : {}) });
    };
    return { game, me, op, use, type };
}

describe('特別な仕組みのワザ', () => {
    it('トリックビンタ：両者が順に選び、あいこはやり直し。勝つと次の番はダメージを受けない', () => {
        const { game, me, op, use } = setup('S10a-024');
        const attacker = me.active;
        use('トリックビンタ');
        const logs = game.logs.length;
        answer(game, [0]);
        expect(game.pendingPrompt.player).toBe(op);
        // 1人目が選んだ手は、記録にも、相手や観戦の画面にも出ない（出した手を変えても、見える中身は同じ）
        const seen = g => JSON.stringify([createGameView(g, op.id), createGameView(g, null)]);
        const other = setup('S10a-024');
        other.use('トリックビンタ');
        answer(other.game, [2]);
        expect(seen(game)).toBe(seen(other.game));
        expect(game.logs.some(log => log.text.startsWith('ジャンケン'))).toBe(false);
        answer(game, [0]);
        answer(game, [0]);
        answer(game, [1]);
        expect(game.hasEffect(attacker, 'preventAll')).toBe(true);
    });

    it('どっすんグースカ：ねむりのコインは2回になる', () => {
        const { me, use, game } = setup('S10a-077', { theirs: byName('ホエルオー') });
        const attacker = me.active;
        const before = game.coinFlips ?? 0;
        use('どっすんグースカ');
        expect(attacker.sleepCoins).toBe(2);
        expect((game.coinFlips ?? 0) - before).toBe(2);
    });

    it('じゅくすいソング：相手のねむりのコインは2回になる', () => {
        const { op, use } = setup('SV3-086', { theirs: byName('ホエルオー') });
        const target = op.active;
        use('じゅくすいソング');
        expect(target.sleepCoins).toBe(2);
    });

    it('サイコアロー：ベンチでも弱点を計算する', () => {
        const weak = usable.find(card => card.kind === 'pokemon' && card.stage === 0 && card.weakness === 'psychic' && card.hp >= 130 && !card.ability && !card.tera);
        const { game, op, use } = setup('S12-044', { opBench: [weak.id] });
        use('サイコアロー');
        answer(game, [op.bench[0]]);
        expect(op.bench[0].damage).toBe(120);
    });

    it('にげきひっさつ：次の自分の番に、れんげきのワザを受けたらきぜつする', () => {
        const { game, me, op, use } = setup('S6K-012');
        const target = op.active;
        use('にげきひっさつ');
        game.turn = target.effects.find(effect => effect.kind === 'rapidDoom').turn;
        const rapid = usable.find(card => card.strike === 'rapid' && card.kind === 'pokemon');
        arrange(game, me.id, { active: rapid.id });
        game.dealAttackDamage({ game, player: me, opponent: op, attacker: me.active, attack: {} }, target, 10);
        expect(target.damage).toBeGreaterThanOrEqual(game.maxHp(target));
    });

    it('きょうふをきざむ：弱点が悪になる', () => {
        const { game, op, use } = setup('S9-065');
        const target = op.active;
        use('きょうふをきざむ');
        expect(game.weaknessOf(target)).toBe('darkness');
    });

    it('もようでつる：山札の草タイプのたねを1枚ベンチに出す', () => {
        const { game, me, use } = setup('SV1a-002');
        const grass = byName('タマゲタケ');
        me.deck.unshift(makeCard(game, grass));
        use('もようでつる');
        expect(game.pendingPrompt.cards.every(inst => game.cardOf(inst).type === 'grass' && game.cardOf(inst).stage === 0)).toBe(true);
        answer(game, [game.pendingPrompt.cards[0].uid]);
        expect(me.bench.length).toBe(2);
    });

    it('みんなでほうでん：ベンチの数×20を足し、弱点は計算しない', () => {
        const weak = usable.find(card => card.kind === 'pokemon' && card.weakness === 'lightning' && card.hp >= 100 && !card.ability);
        const { op, use } = setup('SV1V-084', { bench: [BIG, BIG], theirs: weak.id });
        const target = op.active;
        use('みんなでほうでん');
        expect(target.damage).toBe(50);
    });

    it('かんがえすぎる：次の番の相手のコインは、すべてウラ', () => {
        const { game, op, use } = setup('SV2a-175');
        use('かんがえすぎる');
        expect(game.current).toBe(op.id);
        expect([1, 2, 3, 4, 5, 6].map(() => game.flipCoin())).toEqual(Array(6).fill(false));
    });

    it('ディメンションハンド：ベンチから使えて、番が終わる', () => {
        const { game, me, op, use } = setup(BIG);
        arrange(game, me.id, { bench: [{ id: 'SV2a-203', energies: [energy('psychic'), energy('psychic')] }] });
        expect(game.getLegalActions(me.id).benchAttacks.filter(entry => !entry.reason).length).toBe(1);
        const target = op.active;
        expect(use('ディメンションハンド', me.bench[0])).toBe(true);
        expect(target.damage).toBeGreaterThanOrEqual(120);
        expect(game.current).toBe(op.id);
    });

    it('ディメンションハンド：CPU もベンチから使う', () => {
        const { game, me } = setup(BIG);
        arrange(game, me.id, { active: BIG, bench: [{ id: 'SV2a-203', energies: [energy('psychic'), energy('psychic')] }], hand: [] });
        expect(chooseCpuCommand(game, me.id)).toEqual({ type: 'attack', index: CARDS['SV2a-203'].attacks.findIndex(attack => attack.fromBench), pokemon: me.bench[0].id });
    });

    it('かれきのろうごく：相手のワザのエネルギーが2個増える', () => {
        const { game, op, use } = setup('SV2P-012', { theirs: byName('ホエルオー') });
        const target = op.active;
        const attack = game.attacksOf(target)[0];
        const before = game.attackCost(target, attack).length;
        use('かれきのろうごく');
        expect(game.attackCost(target, attack).length).toBe(before + 2);
    });

    it('どんよくバインド：相手のワザのエネルギーが2個増える', () => {
        const { game, op, use } = setup('SV4M-009', { theirs: byName('ホエルオー') });
        const target = op.active;
        const attack = game.attacksOf(target)[0];
        const before = game.attackCost(target, attack).length;
        use('どんよくバインド');
        expect(game.attackCost(target, attack).length).toBe(before + 2);
    });

    it('こおりのつぶて：相手が闘タイプなら30足す', () => {
        const fighter = usable.find(card => card.kind === 'pokemon' && card.type === 'fighting' && card.stage === 0 && card.hp >= 100 && !card.ability && card.weakness !== 'water');
        const { op, use } = setup('SV3a-063', { theirs: fighter.id });
        const target = op.active;
        use('こおりのつぶて');
        expect(target.damage).toBe(40);
    });

    it('アベンジナックル：前の相手の番に自分の闘ポケモンがワザできぜつしていたら120足す', () => {
        const { game, me, op, use } = setup('SV4a-281');
        me.knockedOutByAttackTurn = game.turn - 1;
        me.knockedOutByAttackTypes = ['fighting'];
        const target = op.active;
        use('アベンジナックル');
        expect(target.damage).toBeGreaterThanOrEqual(150);
    });

    it('たつじんのムチ：この番に手札からどうぐをつけていたら70足す', () => {
        const { game, me, op, use } = setup('SV4K-072', { theirs: byName('ホエルオー') });
        me.hand = [makeCard(game, byName('ふうせん'))];
        game.applyCommand(me.id, { type: 'playTrainer', uid: me.hand[0].uid, target: me.active.id });
        const target = op.active;
        use('たつじんのムチ');
        expect(target.damage).toBe(120 - 30); // ホエルオーは闘に抵抗力がある（足していなければ20）
    });
});
