import { describe, it, expect } from 'vitest';
import { CARDS } from '../public/js/card-data.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { startedGame, arrange, answer, makeCard } from './helpers.js';

const all = Object.values(CARDS);
const id = name => {
    const card = all.find(item => item.name === name && item.supported);
    if (!card) throw new Error(`使えないカード: ${name}`);
    return card.id;
};
const energy = type => `basic-${type}-energy`;
const vanilla = 'MC-083';
const striker = strike => all.find(card => card.supported && card.strike === strike && card.stage === 0 && !card.ability).id;

function midGame(seed = 1) {
    const game = startedGame(seed);
    game.turn = 3;
    game.current = 0;
    game.players.forEach(player => { player.turnsTaken = 2; });
    arrange(game, 0, { active: vanilla, bench: [], hand: [], deck: Array(20).fill(energy('fire')) });
    arrange(game, 1, { active: { id: id('カビゴン') }, bench: [vanilla], hand: [], deck: Array(20).fill(energy('fire')) });
    return game;
}

// 自分のバトル場に name を出し、name のワザ attack を使う（コストぶんのエネルギーをつける）
function attack(game, name, attackName, { tool } = {}) {
    const card = all.find(item => item.name === name && item.supported && item.attacks.some(a => a.name === attackName));
    const player = game.players[game.current];
    const index = card.attacks.findIndex(item => item.name === attackName);
    const cost = card.attacks[index].cost.map(type => energy(type === 'colorless' ? 'fire' : type));
    if (game.topCard(player.active).id !== card.id) arrange(game, player.id, { active: { id: card.id, energies: cost, tool } });
    const ok = game.applyCommand(player.id, { type: 'attack', index });
    if (!ok) throw new Error(game.lastError);
}
// 出てきた選択に、CPU の答えで答え続ける
function settle(game) {
    for (let guard = 0; game.pendingPrompt && guard < 30; guard++) {
        const prompt = game.pendingPrompt;
        const value = prompt.cpuAnswer ? prompt.cpuAnswer(game, prompt) : prompt.type === 'confirm' ? true : Array.from({ length: Math.max(prompt.min, Math.min(1, prompt.max)) }, (_, i) => i);
        if (!game.applyCommand(prompt.player.id, { type: 'answer', answer: value })) throw new Error(game.lastError);
    }
}

describe('ロストゾーンを使う V のワザ', () => {
    it('ギラティナVの「アビスシーク」は4枚見て2枚を手札に加え、残りをロストゾーンに置く', () => {
        const game = midGame();
        attack(game, 'ギラティナV', 'アビスシーク');
        settle(game);
        expect(game.players[0].lostZone).toHaveLength(2);
    });
    it('プテラVSTARの「ロストダイブ」は山札を3枚、ロストゾーンに置く', () => {
        const game = midGame();
        attack(game, 'プテラVSTAR', 'ロストダイブ');
        settle(game);
        expect(game.players[0].lostZone).toHaveLength(3);
    });
    it('ギラティナVSTARの「スターレクイエム」は10枚以上で使えて、相手をきぜつさせる', () => {
        const game = midGame();
        const card = CARDS[id('ギラティナVSTAR')];
        const index = card.attacks.findIndex(item => item.name === 'スターレクイエム');
        arrange(game, 0, { active: { id: card.id, energies: [energy('grass'), energy('psychic')] } });
        expect(game.applyCommand(0, { type: 'attack', index })).toBe(false);
        game.players[0].lostZone = Array.from({ length: 10 }, () => makeCard(game, energy('fire')));
        expect(game.applyCommand(0, { type: 'attack', index })).toBe(true);
        settle(game);
        expect(game.players[0].prizes).toHaveLength(5);
    });
    it('ロトムVの「スクラップショート」は、ロストゾーンに置いたどうぐの数だけダメージが増える', () => {
        const game = midGame();
        arrange(game, 0, { active: { id: id('ロトムV'), energies: [energy('lightning'), energy('lightning')] } });
        game.players[0].discard = [makeCard(game, id('いちげきの巻物 貫通の巻'))];
        attack(game, 'ロトムV', 'スクラップショート');
        const defender = game.players[1].active;
        settle(game);
        expect(game.players[0].lostZone).toHaveLength(1);
        expect(defender.damage).toBe(80);
    });
});

describe('番・勝ち・特性を持つワザ', () => {
    it('オリジンディアルガVSTARの「スタークロノス」のあと、もう1回自分の番が来て、「次の相手の番」の効果は残る', () => {
        const game = midGame();
        arrange(game, 1, { active: { id: vanilla }, bench: [id('カビゴン')] });
        game.addPlayerEffect(game.players[1], 'itemLock', game.turn + 1);
        attack(game, 'オリジンディアルガVSTAR', 'スタークロノス');
        settle(game);
        expect(game.current).toBe(0);
        expect(game.turn).toBe(4);
        game.applyCommand(0, { type: 'endTurn' });
        settle(game);
        expect(game.current).toBe(1);
        expect(game.hasPlayerEffect(game.players[1], 'itemLock')).toBe(true);
    });
    it('アンノーンVの「ビクトリーシンボル」は、サイドが残り1枚なら勝ち', () => {
        const game = midGame();
        game.players[0].prizes.length = 1;
        attack(game, 'アンノーンV', 'ビクトリーシンボル');
        expect(game.winner).toBe(0);
        expect(game.endReason).toBe('effect');
    });
    it('プテラVSTARの「エンシェントスター」で、相手のポケモンVの特性がなくなる', () => {
        const game = midGame();
        arrange(game, 1, { active: id('ロトムV'), bench: [vanilla] });
        const target = game.players[1].active;
        expect(game.abilitySuppressed(target)).toBe(false);
        attack(game, 'プテラVSTAR', 'エンシェントスター');
        settle(game);
        expect(game.abilitySuppressed(target)).toBe(true);
    });
    it('アンノーンVSTARの「スターサイファー」で、相手の弱点が超になる', () => {
        const game = midGame();
        attack(game, 'アンノーンVSTAR', 'スターサイファー');
        settle(game);
        expect(game.weaknessOf(game.players[1].active)).toBe('psychic');
    });
});

describe('ワザを借りる・参照する', () => {
    it('レジドラゴVSTARは、トラッシュのドラゴンポケモンのワザを使う', () => {
        const game = midGame();
        game.players[0].discard = [makeCard(game, id('ギラティナV'))];
        arrange(game, 1, { active: id('カビゴン'), bench: [vanilla] });
        attack(game, 'レジドラゴVSTAR', 'りゅうむそう');
        answer(game, [game.pendingPrompt.options.findIndex(label => label.includes('ひきさく'))]);
        settle(game);
        expect(game.logs.some(entry => entry.text === '「ひきさく」として使う')).toBe(true);
    });
    it('ミュウVMAXは、ベンチの「フュージョン」のワザを使う', () => {
        const game = midGame();
        const fusion = striker('fusion');
        arrange(game, 0, { active: { id: id('ミュウVMAX'), energies: [energy('fire'), energy('fire')] }, bench: [fusion] });
        attack(game, 'ミュウVMAX', 'クロスフュージョン');
        expect(game.pendingPrompt.purpose).toBe('copy-attack');
    });
    it('ドラピオンVの「ワイルドスタイル」は、相手のいちげき・れんげき・フュージョンの数だけ[C]が減る', () => {
        const game = midGame();
        arrange(game, 0, { active: id('ドラピオンV') });
        arrange(game, 1, { active: striker('single'), bench: [striker('rapid')] });
        const active = game.players[0].active;
        expect(game.attackCost(active, game.attacksOf(active)[0])).toHaveLength(2);
    });
    it('アップリューVの「すっぱいだえき」で、相手のワザに[C]が2個多くいる', () => {
        const game = midGame();
        arrange(game, 1, { active: id('カビゴン'), bench: [vanilla] });
        const defender = game.players[1].active;
        const before = game.attackCost(defender, game.attacksOf(defender)[0]).length;
        attack(game, 'アップリューV', 'すっぱいだえき');
        expect(game.attackCost(defender, game.attacksOf(defender)[0]).length).toBe(before + 2);
    });
    it('アローラ ロコンVSTARの「スノーミラージュ」のあと、特性を持つポケモンからのダメージを受けない', () => {
        const game = midGame();
        attack(game, 'アローラ ロコンVSTAR', 'スノーミラージュ');
        settle(game);
        const fox = game.players[0].active;
        const hitter = arrange(game, 1, { active: id('ロトムV') }).active;
        const ctx = { game, player: game.players[1], attacker: hitter, defender: fox, attack: {}, damage: 100 };
        expect(game.dealAttackDamage(ctx, fox, 100)).toBe(0);
    });
    it('ゼラオラVは、前の番に別の「れんげき」がワザを使っていたら、ベンチにも160ダメージ', () => {
        const game = midGame();
        arrange(game, 1, { active: id('カビゴン'), bench: [vanilla] });
        game.players[0].lastAttack = { turn: game.turn - 2, pokemonId: 'x', cardId: striker('rapid'), attack: 'a' };
        attack(game, 'ゼラオラV', 'クロスフィスト');
        const bench = game.players[1].bench[0];
        settle(game);
        expect(game.logs.some(entry => entry.text.includes('160ダメージ'))).toBe(true);
        expect(bench).toBeDefined();
    });
});

describe('V の特性・進化元', () => {
    it('ホウオウVの「ふっかつのほのお」は、トラッシュからベンチに出してエネルギーをつけ、番が終わる', () => {
        const game = midGame();
        const phoenix = makeCard(game, id('ホウオウV'));
        game.players[0].discard = [phoenix, makeCard(game, energy('fire'))];
        expect(game.getLegalActions(0).discardActions).toHaveLength(1);
        game.applyCommand(0, { type: 'useDiscardAction', uid: phoenix.uid });
        settle(game);
        expect(game.players[0].bench[0].energies).toHaveLength(1);
        expect(game.current).toBe(1);
    });
    it('ドンカラスVは、どうぐを4枚までつけられる', () => {
        const game = midGame();
        const player = game.players[0];
        arrange(game, 0, { active: id('ドンカラスV') });
        for (let i = 0; i < 4; i++) {
            const tool = makeCard(game, id('いちげきの巻物 貫通の巻'));
            player.hand.push(tool);
            expect(game.applyCommand(0, { type: 'playTrainer', uid: tool.uid, target: player.active.id })).toBe(true);
        }
        expect(game.toolsOf(player.active)).toHaveLength(4);
        const extra = makeCard(game, id('いちげきの巻物 貫通の巻'));
        player.hand.push(extra);
        expect(game.applyCommand(0, { type: 'playTrainer', uid: extra.uid, target: player.active.id })).toBe(false);
    });
    it('進化元のVが入り、VSTARに進化できる', () => {
        for (const name of ['グレイシア', 'デオキシス', 'ルカリオ', 'ダークライ']) {
            const game = midGame();
            const player = arrange(game, 0, { active: id(`${name}V`), hand: [id(`${name}VSTAR`)] });
            expect(game.applyCommand(0, { type: 'evolve', uid: player.hand[0].uid, target: player.active.id }), name).toBe(true);
        }
    });
});

describe('すべての V の効果', () => {
    it('V・VMAX・VSTAR は、すべて使える', () => {
        expect(all.filter(card => ['v', 'vmax', 'vstar'].includes(card.rule) && !card.supported).map(card => card.name)).toEqual([]);
    });
});

describe('V-UNION', () => {
    const pieces = all.filter(card => card.rule === 'vunion').map(card => card.id);

    it('トラッシュに4枚そろうと、対戦中に1回だけベンチに出せる。ワザは4枚ぶん使え、きぜつするとサイド3枚', () => {
        const game = midGame();
        const player = game.players[0];
        player.discard = pieces.slice(0, 3).map(card => makeCard(game, card));
        expect(game.getLegalActions(0).discardActions).toEqual([]);
        player.discard.push(makeCard(game, pieces[3]));
        const [action] = game.getLegalActions(0).discardActions;
        expect(game.applyCommand(0, { type: 'useDiscardAction', uid: action.uid })).toBe(true);
        const union = player.bench[0];
        expect(union.cards).toHaveLength(4);
        expect(game.topCard(union)).toMatchObject({ hp: 310, stage: null, rule: 'vunion' });
        expect(game.attacksOf(union).map(item => item.name)).toEqual(['ユニオンゲイン', 'たべほうだい', 'バーストホイール', 'ライトニングボール']);
        expect(game.devolve(union)).toEqual([]);
        player.discard = pieces.map(card => makeCard(game, card));
        expect(game.getLegalActions(0).discardActions).toEqual([]);
        union.damage = 310;
        const before = game.players[1].prizes.length;
        game.current = 1;
        game.checkKnockouts();
        expect(before - game.players[1].prizes.length).toBe(3);
        expect(player.discard).toHaveLength(8);
    });

    it('バーストホイールは、トラッシュしたエネルギーの数×100ダメージ', () => {
        const game = midGame();
        const player = game.players[0];
        player.discard = pieces.map(card => makeCard(game, card));
        game.applyCommand(0, { type: 'useDiscardAction', uid: player.discard[0].uid });
        const union = player.bench.shift();
        union.energies = ['lightning', 'fire', 'fire'].map(type => makeCard(game, energy(type)));
        player.active = union;
        const defender = game.players[1].active;
        const hp = game.maxHp(defender);
        expect(game.applyCommand(0, { type: 'attack', index: 2 })).toBe(true);
        expect(union.energies).toHaveLength(0);
        expect(Math.min(defender.damage, hp)).toBe(Math.min(300, hp));
    });

    it('手札からは出せない（たねポケモンではない）', () => {
        const game = midGame();
        const player = arrange(game, 0, { hand: [pieces[0]] });
        expect(game.applyCommand(0, { type: 'playBasic', uid: player.hand[0].uid })).toBe(false);
        expect(game.getLegalActions(0).hand).toEqual({});
    });
});
