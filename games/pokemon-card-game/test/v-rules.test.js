import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { CARDS, UNIMPLEMENTED_RULES, RULE_TEXTS } from '../public/js/card-data.js';
import { validateDeck } from '../public/js/deck-rules.js';
import { cardPool } from '../public/js/deck-builder.js';
import { createGameView } from '../public/js/game-view.js';
import { cardDetail, cardFace } from '../public/js/ui/card-view.js';
import { startedGame, arrange, snapshot, PLAYERS } from './helpers.js';

const byName = name => Object.values(CARDS).find(card => card.name === name && card.supported);
const idOf = name => byName(name).id;

// 3ターン目（どちらも最初の番を終えた後）の、手番のプレイヤーの番にする
function midGame(seed = 1) {
    const game = startedGame(seed);
    game.players.forEach(player => { player.isCPU = true; }); // 選択待ちは、CPU の答えで進める
    game.turn = 3;
    game.players.forEach(player => { player.turnsTaken = 2; });
    game.turnState.energyAttached = false;
    return { game, me: game.current, opp: 1 - game.current };
}

// 相手のポケモンをきぜつさせて、とったサイドの枚数を返す
function prizesTakenByKnockOut(cards) {
    const { game, me, opp } = midGame();
    arrange(game, me, { active: idOf('アルセウスV'), prizes: Array(6).fill('basic-fire-energy') });
    const defender = arrange(game, opp, { active: { cards, damage: 9999 }, bench: [idOf('アルセウスV')] });
    game.checkKnockouts();
    expect(defender.active).toBe(null); // きぜつして、バトル場が空く
    return 6 - game.players[me].prizes.length;
}

describe('ポケモンV・VMAX・VSTAR・かがやく：サイドの枚数', () => {
    it('V と VSTAR は2枚、VMAX は3枚、かがやくは1枚（ex は2枚・メガシンカex は3枚のまま）', () => {
        const prize = name => Game.prototype.prizeValue(byName(name));
        expect([prize('アルセウスV'), prize('アルセウスVSTAR'), prize('レジエレキVMAX'), prize('かがやくサーナイト')]).toEqual([2, 2, 3, 1]);
        expect(prize('ミライドンex')).toBe(2);
        expect(Object.values(CARDS).find(card => card.rule === 'mega' && card.supported)).toBeTruthy();
    });

    it('きぜつしたとき、相手はその枚数のサイドをとる', () => {
        expect(prizesTakenByKnockOut([idOf('アルセウスV')])).toBe(2);
        expect(prizesTakenByKnockOut([idOf('アルセウスV'), idOf('アルセウスVSTAR')])).toBe(2);
        expect(prizesTakenByKnockOut([idOf('かがやくサーナイト')])).toBe(1);
        const vmax = Object.values(CARDS).find(card => card.rule === 'vmax' && card.supported);
        const base = Object.values(CARDS).find(card => card.name === vmax.evolvesFrom);
        expect(prizesTakenByKnockOut([base.id, vmax.id])).toBe(3);
    });

    it('VSTAR・VMAX は、同じ名前の V から進化できる（stage 1）', () => {
        const vstar = byName('アルセウスVSTAR');
        expect([vstar.rule, vstar.stage, vstar.evolvesFrom]).toEqual(['vstar', 1, 'アルセウスV']);
        expect(byName('アルセウスV').stage).toBe(0);
    });

    it('ルールが入ったので、V・VMAX・VSTAR・かがやくは使える。V-UNION だけは、まだ使えない', () => {
        expect([...UNIMPLEMENTED_RULES]).toEqual(['vunion']);
        expect(Object.values(CARDS).filter(card => card.rule === 'vunion').every(card => !card.supported)).toBe(true);
        ['v', 'vmax', 'vstar', 'radiant'].forEach(rule => {
            expect(Object.values(CARDS).some(card => card.rule === rule && card.supported), rule).toBe(true);
            expect(RULE_TEXTS[rule], rule).toBeTruthy();
        });
    });
});

describe('VSTARパワー：対戦中に1回だけ', () => {
    // V の上に VSTAR をのせたポケモン
    const vstarPokemon = name => ({ cards: [idOf(CARDS[idOf(name)].evolvesFrom), idOf(name)] });

    it('特性のVSTARパワーを使うと、そのプレイヤーに使用済みの印が立ち、もう使えない', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { active: vstarPokemon('アルセウスVSTAR'), deck: Array(10).fill('basic-fire-energy') });
        expect(player.vstarUsed).toBe(false);
        expect(game.checkAbility(player, player.active.id)).toBe(null);
        expect(game.applyCommand(me, { type: 'useAbility', target: player.active.id })).toBe(true);
        while (game.pendingPrompt) runCpuStep(game);
        expect(player.vstarUsed).toBe(true);
        expect(game.checkAbility(player, player.active.id)).toMatch(/VSTARパワー/);
        // 番が変わっても、対戦中は使えない
        game.turnState.abilitiesUsed = [];
        expect(game.checkAbility(player, player.active.id)).toMatch(/VSTARパワー/);
    });

    it('ワザのVSTARパワーを使うと、特性のVSTARパワーも使えなくなる（合わせて1回）', () => {
        const { game, me, opp } = midGame();
        const spec = vstarPokemon('ジバコイルVSTAR');
        const player = arrange(game, me, { active: { ...spec, energies: Array(5).fill('basic-lightning-energy') } });
        arrange(game, opp, { active: idOf('アルセウスV'), bench: [idOf('アルセウスV'), idOf('アルセウスV')] });
        const index = game.attacksOf(player.active).findIndex(attack => attack.name === 'エレクトロスター');
        expect(game.checkAttack(player, index)).toBe(null);
        expect(game.applyCommand(me, { type: 'attack', index })).toBe(true);
        while (game.pendingPrompt) runCpuStep(game);
        expect(player.vstarUsed).toBe(true);
        expect(game.checkAttack(player, index)).toMatch(/VSTARパワー/);
        // 別のVSTARの特性も使えない
        arrange(game, me, { bench: [vstarPokemon('アルセウスVSTAR')] });
        expect(game.checkAbility(player, player.bench[0].id)).toMatch(/VSTARパワー/);
        // VSTARパワーでないワザは、使えるまま
        const normal = game.attacksOf(player.active).findIndex(attack => attack.name === 'マグネグリップ');
        expect(game.checkAttack(player, normal)).toBe(null);
    });

    it('印はプレイヤーごと。相手がVSTARパワーを使っても、自分は使える', () => {
        const { game, me, opp } = midGame();
        const mine = arrange(game, me, { active: vstarPokemon('アルセウスVSTAR') });
        const theirs = arrange(game, opp, { active: vstarPokemon('アルセウスVSTAR') });
        theirs.vstarUsed = true;
        expect(game.checkAbility(mine, mine.active.id)).toBe(null);
    });

    it('印は、見える状態（view）にも出る（おたがいに見える）', () => {
        const { game, me, opp } = midGame();
        arrange(game, me, {});
        game.players[me].vstarUsed = true;
        const view = createGameView(game, opp);
        expect(view.players.map(player => player.vstarUsed)).toEqual(game.players.map(player => player.vstarUsed));
        expect(view.players[me].vstarUsed).toBe(true);
    });

    it('VSTARパワーを使う対戦も、記録から同じ状態を作り直せる（CPU どうしの対戦）', () => {
        const deck = [
            ...Array(4).fill(idOf('アルセウスV')), ...Array(4).fill(idOf('アルセウスVSTAR')),
            ...Array(4).fill(idOf('ジバコイルV')), ...Array(4).fill(idOf('ジバコイルVSTAR')),
            ...Array(44).fill('basic-lightning-energy')
        ];
        expect(validateDeck(deck, 'extra')).toBe(null);
        const players = PLAYERS.map(player => ({ ...player, isCPU: true }));
        const options = { seed: 7, decks: [deck, deck] };
        const game = new Game(players, options);
        game.setup();
        for (let i = 0; i < 250 && game.phase !== 'end'; i++) runCpuStep(game);
        const replayed = Game.replay(players, options, game.commands);
        expect(replayed.players.map(player => player.vstarUsed)).toEqual(game.players.map(player => player.vstarUsed));
        expect(snapshot(replayed)).toBe(snapshot(game));
    });
});

describe('かがやくポケモン：デッキに1枚まで', () => {
    const basicEnergy = Object.values(CARDS).find(card => card.kind === 'energy' && card.basic && card.energyType === 'fire').id;
    const radiants = Object.values(CARDS).filter(card => card.rule === 'radiant' && card.supported);

    it('かがやくポケモンは、1枚なら入れられる', () => {
        expect(radiants.length).toBeGreaterThanOrEqual(2);
        expect(validateDeck([radiants[0].id, ...Array(59).fill(basicEnergy)], 'extra')).toBe(null);
    });

    it('かがやくポケモンを2枚入れると、同じカードでも別のカードでも、デッキにできない', () => {
        expect(validateDeck([radiants[0].id, radiants[0].id, ...Array(58).fill(basicEnergy)], 'extra')).toMatch(/かがやく/);
        expect(validateDeck([radiants[0].id, radiants[1].id, ...Array(58).fill(basicEnergy)], 'extra')).toMatch(/かがやく/);
    });

    it('V・VSTAR は、同じ名前のカードの4枚まで（ふつうのカードと同じ）', () => {
        const v = idOf('アルセウスV');
        expect(validateDeck([...Array(4).fill(v), ...Array(56).fill(basicEnergy)], 'extra')).toBe(null);
        expect(validateDeck([...Array(5).fill(v), ...Array(55).fill(basicEnergy)], 'extra')).toMatch(/4枚まで/);
    });

    it('V 系は、エクストラのカード一覧に出る。スタンダードの一覧には出ない（E〜G のカードなので）', () => {
        const id = idOf('アルセウスV');
        expect(cardPool('extra')).toContain(id);
        expect(cardPool('standard')).not.toContain(id);
    });
});

describe('V 系の表示', () => {
    it('カードの角に、V・VMAX・VSTAR・かがやくの印が出る。説明にサイドの枚数が出る', () => {
        expect(cardFace(idOf('アルセウスV'))).toContain('>V<');
        expect(cardFace(idOf('アルセウスVSTAR'))).toContain('>VSTAR<');
        expect(cardFace(idOf('レジエレキVMAX'))).toContain('>VMAX<');
        expect(cardFace(idOf('かがやくサーナイト'))).toContain('>かがやく<');
        expect(cardDetail(idOf('アルセウスV'))).toContain('サイドを2枚');
        expect(cardDetail(idOf('レジエレキVMAX'))).toContain('サイドを3枚');
    });

    it('VSTARパワーのワザ・特性には、「VSTARパワー」の印が付く', () => {
        expect(cardDetail(idOf('アルセウスVSTAR'))).toContain('tag-vstar');
        expect(cardDetail(idOf('ジバコイルVSTAR'))).toContain('tag-vstar');
        expect(cardDetail(idOf('アルセウスV'))).not.toContain('tag-vstar');
    });
});

describe('V 系の効果（一部）', () => {
    it('トリニティチャージ：山札の基本エネルギーを、自分の「ポケモンV」に好きなようにつける', () => {
        const { game, me, opp } = midGame();
        const v = idOf('アルセウスV');
        const player = arrange(game, me, {
            active: { id: v, energies: ['basic-fire-energy', 'basic-fire-energy'] },
            bench: [v, idOf('かがやくサーナイト')],
            deck: Array(6).fill('basic-fire-energy')
        });
        arrange(game, opp, { active: idOf('アルセウスV') });
        const index = game.attacksOf(player.active).findIndex(attack => attack.name === 'トリニティチャージ');
        expect(game.checkAttack(player, index)).toBe(null);
        game.applyCommand(me, { type: 'attack', index });
        // 選べるだけ選び、最初のポケモンにつける
        while (game.pendingPrompt) {
            const prompt = game.pendingPrompt;
            game.applyCommand(prompt.player.id, { type: 'answer', answer: prompt.type === 'cards' ? Array.from({ length: prompt.max }, (_, i) => i) : [0] });
        }
        const onV = player.active.energies.length + player.bench[0].energies.length;
        expect(onV).toBe(5); // 3枚つく
        expect(player.bench[1].energies).toHaveLength(0); // 「ポケモンV」以外にはつかない
    });

    it('ビクティニV/Vバレット：相手のバトルポケモンが「ポケモンV」なら、50ダメージ追加', () => {
        const attack = byName('ビクティニV').attacks.find(a => a.name === 'Vバレット');
        const damageAgainst = defenderName => {
            const { game, me, opp } = midGame();
            const player = arrange(game, me, { active: { id: idOf('ビクティニV'), energies: ['basic-fire-energy', 'basic-fire-energy'] } });
            const defender = arrange(game, opp, { active: defenderName, bench: [idOf('アルセウスV')] });
            const index = game.attacksOf(player.active).findIndex(a => a.name === attack.name);
            game.applyCommand(me, { type: 'attack', index });
            while (game.pendingPrompt) runCpuStep(game);
            return defender.active ? defender.active.damage : null;
        };
        const plain = Object.values(CARDS).find(card => card.kind === 'pokemon' && !card.rule && card.stage === 0 && card.hp >= 100 && card.supported && !card.weakness && !card.resistance);
        const withoutV = damageAgainst(plain.id);
        const withV = damageAgainst(idOf('アルセウスV'));
        expect(withV - withoutV).toBe(50);
    });
});
