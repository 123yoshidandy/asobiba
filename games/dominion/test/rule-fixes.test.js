import { describe, it, expect } from 'vitest';
import { resultRank } from '../public/js/game-view.js';
import { createGame, makeCards, DEFAULT_KINGDOM } from './helpers.js';

// 拡張のカードで、簡単にしていたところをルールどおりに直したもの（Issue #5）
// どのテストも、操作を applyCommand で行って記録し、同じ準備をしたゲームに記録を流して同じ結果になることを確かめる

const ids = (cards) => cards.map(card => card.id);

// build で同じ状態のゲームを作り、act で操作する。記録した操作を作り直したゲームに流して、ログが同じになるかを確かめる
const scenario = (build, act) => {
    const game = build();
    act(game);
    const again = build();
    game.commands.forEach(({ playerId, ...command }) => expect(again.applyCommand(playerId, command)).toBe(true));
    expect(again.logs).toEqual(game.logs);
    return game;
};

const current = (game) => game.getCurrentPlayer();
const send = (game, command, player = current(game)) => expect(game.applyCommand(player.id, command)).toBe(true);
const playCard = (game, id) => send(game, { type: 'play', cardIndex: current(game).hand.findIndex(card => card.id === id) });
const answer = (game, value) => {
    const prompt = game.pendingPrompt;
    expect(prompt).toBeTruthy();
    send(game, { type: 'answer', answer: value, promptId: prompt.id }, game.getController(prompt.player));
};
const pick = (game, id) => answer(game, [game.pendingPrompt.cards.findIndex(card => card.id === id)]);
// 手番のプレイヤーのターンを終える（残った選択には、いいえか先頭で答える）
const endTurn = (game) => {
    send(game, { type: 'endTurn' });
    while (game.pendingPrompt) answer(game, game.pendingPrompt.type === 'confirm' ? false : [0]);
};

const setup = (kingdom, options = {}, prepare = () => {}) => () => {
    const game = createGame(['A', 'B'], kingdom, { colonies: false, shelters: false, ...options });
    game.players.forEach(player => {
        player.deck = makeCards(Array(12).fill('COPPER'));
        player.discard = [];
    });
    prepare(game, current(game));
    return game;
};

describe('ルールどおりに直したカード', () => {
    it('改築で廃棄したカードの「廃棄したとき」の効果は、獲得するカードを選ぶ前に起きる', () => {
        const kingdom = ['remodel', 'squire', 'witch', ...DEFAULT_KINGDOM.filter(id => id !== 'witch').slice(0, 7)];
        const game = scenario(setup(kingdom, {}, (g, p) => { p.hand = makeCards(['REMODEL', 'SQUIRE', 'COPPER', 'COPPER', 'COPPER']); }), (g) => {
            playCard(g, 'remodel');
            pick(g, 'squire');
            // 先に従者の効果（アタックカードの獲得）を選ぶ
            expect(g.pendingPrompt.title).toBe('従者');
            pick(g, 'witch');
            expect(g.pendingPrompt.title).toBe('改築');
            pick(g, 'silver');
        });
        expect(ids(current(game).discard)).toEqual(['witch', 'silver']);
    });

    it('カメレオンの習性：効果で直接得る財宝（灯台）も、カードを引くことに入れ替わる', () => {
        const kingdom = ['lighthouse', ...DEFAULT_KINGDOM.slice(0, 9)];
        const game = scenario(setup(kingdom, { landscapes: ['way_of_the_chameleon'] }, (g, p) => { p.hand = makeCards(['LIGHTHOUSE', 'ESTATE']); }), (g) => {
            playCard(g, 'lighthouse');
            answer(g, [g.pendingPrompt.options.findIndex(option => option.startsWith('カメレオンの習性'))]);
        });
        const player = current(game);
        expect(player.coins).toBe(0);
        expect(ids(player.hand)).toEqual(['estate', 'copper']);
        expect(player.chameleonActive).toBe(false);
    });

    describe('守備隊', () => {
        const kingdom = ['forts', 'townsfolk', ...DEFAULT_KINGDOM.slice(0, 8)];
        const build = setup(kingdom, { ally: 'league_of_bankers' }, (g, p) => { p.hand = makeCards(['GARRISON', 'ESTATE']); });

        it('カードを獲得しなければトークンがないので、次のターンまで場に残らない', () => {
            const game = scenario(build, (g) => {
                playCard(g, 'garrison');
                endTurn(g);
            });
            const player = game.players.find(p => p.discard.some(card => card.id === 'garrison'));
            expect(player).toBeTruthy();
            expect(player.playArea).toHaveLength(0);
        });

        it('カードを獲得すれば、トークンが置かれて場に残る', () => {
            const game = scenario(build, (g) => {
                playCard(g, 'garrison');
                send(g, { type: 'buyPhase' });
                send(g, { type: 'buy', cardId: 'copper' });
                endTurn(g);
            });
            expect(game.players.some(p => ids(p.playArea).includes('garrison'))).toBe(true);
        });
    });

    it('航海の追加のターン：玉座の間で手札からプレイしたカードも3枚に数える', () => {
        const kingdom = ['odysseys', 'townsfolk', ...DEFAULT_KINGDOM.slice(0, 8)];
        const build = setup(kingdom, { ally: 'league_of_bankers' }, (g, p) => {
            p.hand = makeCards(['VOYAGE', 'ESTATE']);
            // 追加のターンの手札
            p.deck = makeCards(['THRONE_ROOM', 'VILLAGE', 'VILLAGE', 'COPPER', 'COPPER', ...Array(8).fill('COPPER')]);
        });
        const game = scenario(build, (g) => {
            playCard(g, 'voyage');
            endTurn(g);
            expect(g.turnState.handPlayLimit).toBe(3);
            playCard(g, 'throne_room');
            pick(g, 'village');
            // 玉座の間と、玉座の間で手札からプレイした村で2枚
            expect(g.turnState.handPlays).toBe(2);
            playCard(g, 'village');
            expect(g.turnState.handPlays).toBe(3);
        });
        // 3枚に達したので、残りの村はプレイできない
        expect(game.applyCommand(current(game).id, { type: 'play', cardIndex: current(game).hand.findIndex(card => card.id === 'village') })).toBe(false);
    });

    it('受け継がれた：初期デッキのどのカードと入れ替えるかを選べる', () => {
        const kingdom = ['village', ...DEFAULT_KINGDOM.filter(id => id !== 'village').slice(0, 9)];
        const build = () => createGame(['A', 'B'], kingdom, { colonies: false, shelters: false, landscapes: ['inherited'], traitPiles: { inherited: 'village' } });
        const game = scenario(build, (g) => {
            expect(g.phase).toBe('setup');
            expect(g.pendingPrompt.purpose).toBe('inherited');
            pick(g, 'copper');
            pick(g, 'estate');
        });
        const [a, b] = game.players;
        const count = (player, id) => player.getAllCards().filter(card => card.id === id).length;
        expect([count(a, 'copper'), count(a, 'estate'), count(a, 'village')]).toEqual([6, 3, 1]);
        expect([count(b, 'copper'), count(b, 'estate'), count(b, 'village')]).toEqual([7, 2, 1]);
        expect(a.hand).toHaveLength(5);
        expect(game.phase).toBe('action');
    });

    it('準備：脇に置いたカードをプレイする順を選べる', () => {
        const kingdom = DEFAULT_KINGDOM;
        const game = scenario(setup(kingdom, { landscapes: ['prepare'] }, (g, p) => { p.hand = makeCards(['VILLAGE', 'SMITHY', 'SILVER', 'COPPER']); }), (g) => {
            const player = current(g);
            send(g, { type: 'buyPhase' });
            send(g, { type: 'buyLandscape', landscapeId: 'prepare' });
            endTurn(g);
            // 相手のターンを終えると、自分のターンの開始時に順番を選ぶ
            send(g, { type: 'endTurn' });
            expect(current(g)).toBe(player);
            expect(g.pendingPrompt.purpose).toBe('prepare-order');
            pick(g, 'smithy');
        });
        const plays = game.logs.map(log => log.message ?? log).filter(message => /は(鍛冶屋|村)をプレイしました$/.test(message));
        expect(plays.map(message => message.match(/は(.+)をプレイしました$/)[1])).toEqual(['鍛冶屋', '村']);
    });

    it('一等航海士：同じ名前のカードを、プレイする枚数を選べる', () => {
        const kingdom = ['first_mate', ...DEFAULT_KINGDOM.slice(0, 9)];
        const game = scenario(setup(kingdom, {}, (g, p) => { p.hand = makeCards(['FIRST_MATE', 'VILLAGE', 'VILLAGE', 'VILLAGE']); }), (g) => {
            playCard(g, 'first_mate');
            pick(g, 'village');
            expect(g.pendingPrompt.purpose).toBe('first-mate-more');
            answer(g, true);
            answer(g, false);
        });
        const player = current(game);
        expect(player.playArea.filter(card => card.id === 'village')).toHaveLength(2);
        expect(player.hand.filter(card => card.id === 'village')).toHaveLength(1);
        expect(player.hand).toHaveLength(6);
    });

    it('長老：ほかの拡張の「1つを選ぶ」カード（執事）でも、もう1つ選べる', () => {
        const kingdom = ['townsfolk', 'steward', ...DEFAULT_KINGDOM.slice(0, 8)];
        const game = scenario(setup(kingdom, { ally: 'league_of_bankers' }, (g, p) => { p.hand = makeCards(['ELDER', 'STEWARD', 'ESTATE']); }), (g) => {
            playCard(g, 'elder');
            pick(g, 'steward');
            expect(g.pendingPrompt.max).toBe(2);
            answer(g, [0, 1]);
        });
        const player = current(game);
        expect(player.coins).toBe(4);
        expect(player.hand).toHaveLength(3);
    });
});

describe('同点の順位', () => {
    it('勝利点が同じなら、手番の少ない人の勝ち。手番も同じなら同じ順位', () => {
        const result = [{ playerId: 1, points: 6, turns: 10 }, { playerId: 0, points: 6, turns: 11 }, { playerId: 2, points: 3, turns: 10 }];
        expect(result.map(entry => resultRank(result, entry))).toEqual([1, 2, 3]);
        const shared = [{ points: 6, turns: 10 }, { points: 6, turns: 10 }];
        expect(shared.map(entry => resultRank(shared, entry))).toEqual([1, 1]);
    });
});

describe('画面の文に合わせて直したカード', () => {
    it('家臣が捨てた坑道は、金貨を獲得できる', () => {
        const game = scenario(setup(['vassal', 'tunnel'], {}, (g, p) => {
            p.hand = makeCards(['VASSAL']);
            p.deck = makeCards(['TUNNEL', 'COPPER']);
        }), (g) => {
            playCard(g, 'vassal');
            answer(g, true);
        });
        expect(ids(current(game).discard)).toEqual(['tunnel', 'gold']);
    });

    it('役人を受けて勝利点カードがないときの公開で、後援者が働く', () => {
        const game = scenario(setup(['bureaucrat', 'patron'], {}, (g, p) => {
            p.hand = makeCards(['BUREAUCRAT']);
            g.getPlayerToLeft(p).hand = makeCards(['PATRON', 'COPPER']);
        }), (g) => {
            playCard(g, 'bureaucrat');
        });
        expect(game.getPlayerToLeft(current(game)).coffers).toBe(1);
    });

    it('巾着切りを受けて銅貨がないときの公開で、後援者が働く', () => {
        const game = scenario(setup(['cutpurse', 'patron'], {}, (g, p) => {
            p.hand = makeCards(['CUTPURSE']);
            g.getPlayerToLeft(p).hand = makeCards(['PATRON', 'SILVER']);
        }), (g) => {
            playCard(g, 'cutpurse');
        });
        expect(game.getPlayerToLeft(current(game)).coffers).toBe(1);
    });

    it('宝の地図で場から廃棄するときも、廃棄したときの効果が起きる', () => {
        const game = scenario(setup(['treasure_map', 'priest'], {}, (g, p) => {
            p.hand = makeCards(['TREASURE_MAP', 'TREASURE_MAP']);
        }), (g) => {
            playCard(g, 'treasure_map');
        });
        expect(current(game).trashedThisTurn).toBe(2);
    });

    it('凶兆で銅貨が足りないときは、捨て札を公開する', () => {
        const game = setup(['patron'], {}, (g, p) => { p.deck = makeCards(['PATRON']); })();
        game.receiveHex(current(game), 'bad_omens');
        expect(current(game).coffers).toBe(1);
    });

    it('笏は、前のターンから場に残る持続カードをプレイし直せない', () => {
        const game = setup(['scepter', 'wharf'], {}, (g, p) => {
            p.hand = [];
            p.playArea = makeCards(['WHARF']);
        })();
        const player = current(game);
        const [scepter] = makeCards(['SCEPTER']);
        player.playArea.push(scepter);
        scepter.onPlay(player, game, scepter);
        expect(game.pendingPrompt.options[1]).toContain('場にない');
    });

    it('そりは、山札の上に獲得したカードも手札に加えられる', () => {
        const game = setup(['sleigh', 'armory'], {}, (g, p) => { p.hand = makeCards(['ARMORY', 'SLEIGH']); })();
        playCard(game, 'armory');
        pick(game, 'silver');
        answer(game, [1]);
        expect(ids(current(game).hand)).toEqual(['silver']);
    });

    it('物見やぐらは、山札の上に獲得したカードも廃棄できる', () => {
        const game = setup(['watchtower', 'armory'], {}, (g, p) => { p.hand = makeCards(['ARMORY', 'WATCHTOWER']); })();
        playCard(game, 'armory');
        pick(game, 'silver');
        answer(game, [1]);
        expect(ids(game.trash)).toContain('silver');
    });

    it('追放（イベント）は、同じ名前のカードのうち選んだ枚数だけ追放する', () => {
        const game = setup(['village'], { landscapes: ['banish'] }, (g, p) => { p.hand = makeCards(['ESTATE', 'ESTATE']); })();
        const player = current(game);
        player.coins = 4;
        send(game, { type: 'buyPhase' });
        send(game, { type: 'buyLandscape', landscapeId: 'banish' });
        answer(game, [0]);
        expect(ids(player.mats.exile)).toEqual(['estate']);
    });

    it('狩人は、アクションが2種類あればどちらを手札に加えるか選べる', () => {
        const game = setup(['hunter', 'village', 'smithy'], {}, (g, p) => {
            p.hand = makeCards(['HUNTER']);
            p.deck = makeCards(['SMITHY', 'VILLAGE', 'COPPER']);
        })();
        playCard(game, 'hunter');
        pick(game, 'village');
        expect(ids(current(game).hand).sort()).toEqual(['copper', 'village']);
        expect(ids(current(game).discard)).toEqual(['smithy']);
    });
});

describe('待ち伏せと分かれた山', () => {
    it('騎士の山の上の1枚を廃棄すると、山が1枚減る', () => {
        const game = setup(['lurker', 'knights'], {}, (g, p) => { p.hand = makeCards(['LURKER']); })();
        const before = game.supply.knights;
        playCard(game, 'lurker');
        answer(game, [0]);
        answer(game, [game.pendingPrompt.cards.findIndex(card => card.types.includes('knight'))]);
        expect(game.supply.knights).toBe(before - 1);
    });
});

describe('脇に置き直した札と、神風で取り除いた山', () => {
    const answer = (game, indices) => game.applyCommand(game.players.indexOf(game.pendingPrompt.player), { type: 'answer', answer: indices });

    it.each([['archive', 'ARCHIVE'], ['crypt', 'CRYPT']])('%s で手札に取った札は、停泊所で脇に置いたあと、もう一度は取れない', (id, key) => {
        const game = createGame(['a', 'b'], [id, 'haven', ...DEFAULT_KINGDOM.slice(0, 8)]);
        const player = game.getCurrentPlayer();
        const [holder, haven] = makeCards([key, 'HAVEN']);
        const held = makeCards(['SILVER', 'GOLD', 'ESTATE']);
        player.hand = [holder, haven];
        if (id === 'archive') {
            player.deck = [...held, ...makeCards(['COPPER', 'COPPER', 'COPPER'])];
            game.applyCommand(0 + game.players.indexOf(player), { type: 'play', cardIndex: 0 });
        } else {
            player.playArea = [...held];
            game.phase = 'night';
            game.applyCommand(game.players.indexOf(player), { type: 'play', cardIndex: 0 });
            answer(game, [0, 1, 2]);
            player.durations.splice(0).forEach(duration => game.runNext(duration.effect));
            game.processEffects();
        }
        const first = game.pendingPrompt.cards[0];
        answer(game, [0]);
        // 取った札を、停泊所で脇に置き直す
        game.phase = 'action';
        player.actions = 1;
        player.hand = [haven, first];
        game.applyCommand(game.players.indexOf(player), { type: 'play', cardIndex: 0 });
        answer(game, [game.pendingPrompt.cards.indexOf(first)]);
        // 次のターンの開始時の効果を順に使う
        player.durations.splice(0).forEach(duration => game.runNext(duration.effect));
        game.processEffects();
        while (game.pendingPrompt) answer(game, [0]);
        const all = [player.hand, player.deck, player.discard, player.playArea, player.setAside].flat();
        expect(all.filter(card => card === first)).toHaveLength(1);
    });

    it('神風で取り除いた騎士の札が場にあっても、工具を使える', () => {
        const game = createGame(['a', 'b'], ['tools', 'knights', ...DEFAULT_KINGDOM.slice(0, 8)]);
        const player = game.getCurrentPlayer();
        const knight = game.pileCards.knights[0];
        game.divineWind();
        game.supply.tools = 10;
        player.playArea = makeCards([knight.toUpperCase(), 'TOOLS']);
        game.phase = 'buy';
        expect(() => {
            game.applyTreasure(player, player.playArea[1]);
            game.processEffects();
        }).not.toThrow();
    });
});

describe('戻す山がないカード', () => {
    it('避難所の共同墓地は、蝶の習性で戻せず、何も獲得しない', () => {
        const game = createGame(['a', 'b'], DEFAULT_KINGDOM, { landscapes: ['way_of_the_butterfly'] });
        const player = game.getCurrentPlayer();
        const [card] = makeCards(['NECROPOLIS']);
        player.playArea = [card];
        expect(game.returnToSupply(player, card)).toBe(false);
        expect(player.playArea).toEqual([card]);
    });

    it('版4までは、これまでどおり取り除く', () => {
        const game = createGame(['a', 'b'], DEFAULT_KINGDOM, { rules: 4 });
        const player = game.getCurrentPlayer();
        const [card] = makeCards(['NECROPOLIS']);
        player.playArea = [card];
        expect(game.returnToSupply(player, card)).toBe(true);
        expect(player.playArea).toEqual([]);
    });

    it('分捕り品は、分捕り品の山の上に戻る', () => {
        const game = createGame(['a', 'b'], ['jewelled_egg', ...DEFAULT_KINGDOM.slice(0, 9)]);
        const player = game.getCurrentPlayer();
        const left = game.nonSupply.loot;
        const [card] = makeCards(['STAFF']);
        player.playArea = [card];
        expect(game.returnToSupply(player, card)).toBe(true);
        expect(game.lootPile[0]).toBe('staff');
        expect(game.nonSupply.loot).toBe(left + 1);
    });
});
