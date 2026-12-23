import { describe, it, expect } from 'vitest';
import { CARDS } from '../public/js/card-data.js';
import { chooseCpuCommand, runCpuStep } from '../public/js/cpu-player.js';
import { startedGame, arrange, makeCard } from './helpers.js';

const all = Object.values(CARDS);
const id = name => all.find(card => card.name === name && card.supported).id;
const energy = type => `basic-${type}-energy`;
const vanilla = 'MC-083';

function midGame() {
    const game = startedGame(1);
    game.turn = 3;
    game.current = 0;
    game.players.forEach(player => { player.turnsTaken = 2; player.isCPU = true; });
    arrange(game, 0, { active: vanilla, bench: [], hand: [], deck: Array(20).fill(energy('fire')) });
    arrange(game, 1, { active: id('カビゴン'), bench: [vanilla], hand: [], deck: Array(20).fill(energy('fire')) });
    return game;
}
function settle(game) {
    for (let guard = 0; game.pendingPrompt && guard < 30; guard++) runCpuStep(game);
    expect(game.pendingPrompt).toBeFalsy();
}
// 手札の name だけを持って、CPU がそれを使うかを確かめる
function playsFromHand(game, name) {
    const player = game.players[0];
    const inst = makeCard(game, id(name));
    player.hand.push(inst);
    expect(CARDS[inst.id].cpuWants(game, player), name).toBe(true);
    expect(game.applyCommand(0, { type: 'playTrainer', uid: inst.uid }), game.lastError).toBe(true);
    settle(game);
}

describe('CPU が使うようにしたトレーナーズ', () => {
    it('使える効果のあるトレーナーズは、どれも CPU が使う条件を持つ（手札から出さないカビゴンドールを除く）', () => {
        const source = all.filter(card => card.kind === 'trainer' && card.supported);
        const names = ['キャンプセット', 'やまびこホーン', 'アルセウスフォン', 'ダメージポンプ', 'カエデ', 'シャクヤ'];
        names.forEach(name => expect(source.find(card => card.name === name).cpuWants, name).toBeTypeOf('function'));
        ['おいわいファンファーレ', 'なみのりビーチ', 'コトブキムラ', 'ハッコウシティ', 'プリズムタワー', 'ミステリーガーデン', '偉大な大樹', '公民館', '夜のアカデミー', '未開の祭壇']
            .forEach(name => expect(source.find(card => card.name === name).cpuWantsUse, name).toBeTypeOf('function'));
    });

    it('キャンプセット・カエデは、ワザを使えないときに使う', () => {
        for (const name of ['キャンプセット', 'カエデ']) {
            const game = midGame();
            playsFromHand(game, name);
            expect(game.current, name).toBe(1);
        }
    });

    it('ダメージポンプは、傷ついたバトルポケモンのダメカンを逃がす', () => {
        const game = midGame();
        arrange(game, 0, { active: { id: vanilla, damage: 40 }, bench: [id('カビゴン')] });
        game.players[0].active.damage = 40;
        playsFromHand(game, 'ダメージポンプ');
        expect(game.players[0].active.damage).toBe(20);
        expect(game.players[0].bench[0].damage).toBe(20);
    });

    it('やまびこホーンは、ボスの指令があるときに使う。アルセウスフォンとシャクヤはサイドを入れ替える', () => {
        const game = midGame();
        game.players[0].hand = [makeCard(game, id('ボスの指令'))];
        game.players[1].discard = [makeCard(game, vanilla)];
        game.players[1].bench = [];
        playsFromHand(game, 'やまびこホーン');
        expect(game.players[1].bench).toHaveLength(1);
        playsFromHand(game, 'アルセウスフォン');
        game.players[0].hand = [makeCard(game, energy('fire')), makeCard(game, energy('fire'))];
        playsFromHand(game, 'シャクヤ');
        expect(game.players[0].prizes).toHaveLength(6);
    });

    it('スタジアムの効果を使うと、選択に答えて進む', () => {
        const cases = {
            'なみのりビーチ': game => arrange(game, 0, { active: id('ゼニガメ'), bench: [{ id: id('ゼニガメ'), energies: [energy('water')] }] }),
            'プリズムタワー': game => arrange(game, 0, { hand: Array(3).fill(energy('fire')) }),
            '夜のアカデミー': game => { arrange(game, 0, { hand: [energy('fire')], deck: [] }); },
            '未開の祭壇': () => {}
        };
        for (const [name, prepare] of Object.entries(cases)) {
            const game = midGame();
            game.stadium = { inst: makeCard(game, id(name)), owner: 0 };
            prepare(game);
            const player = game.players[0];
            expect(CARDS[game.stadium.inst.id].cpuWantsUse(game, player), name).toBe(true);
            expect(game.applyCommand(0, { type: 'useStadium' }), `${name} ${game.lastError}`).toBe(true);
            settle(game);
        }
    });

    it('トラッシュの V-UNION を、CPU は組み合わせて出す', () => {
        const game = midGame();
        game.players[0].discard = all.filter(card => card.rule === 'vunion').map(card => makeCard(game, card.id));
        expect(chooseCpuCommand(game, 0).type).toBe('useDiscardAction');
    });
});
