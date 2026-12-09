import { describe, it, expect } from 'vitest';
import {
    createGame, applyCommand, evaluateHand, payout, handIndex, handDeck, normalizePaytable, normalizeRounds,
    HANDS, START_CREDITS, DOUBLE_LIMIT, PAYTABLES, rankOf
} from '../public/js/game.js';
import { cards } from './helpers.js';

const hand = (text) => evaluateHand(cards(text));

describe('役の判定', () => {
    it('すべての役を見分ける', () => {
        expect(hand('S10 SJ SQ SK SA')).toBe('royal');
        expect(hand('H5 H6 H7 H8 H9')).toBe('straightFlush');
        expect(hand('SA S2 S3 S4 S5')).toBe('straightFlush'); // A-2-3-4-5 のストレートフラッシュ
        expect(hand('S8 H8 D8 C8 SK')).toBe('four');
        expect(hand('SQ HQ DQ C4 S4')).toBe('fullHouse');
        expect(hand('D2 D6 D9 DJ DK')).toBe('flush');
        expect(hand('C5 H6 D7 S8 C9')).toBe('straight');
        expect(hand('SA H2 D3 S4 C5')).toBe('straight');
        expect(hand('S10 HJ DQ SK CA')).toBe('straight'); // A ハイ
        expect(hand('S7 H7 D7 CK S2')).toBe('three');
        expect(hand('SJ HJ D5 C5 SA')).toBe('twoPair');
    });

    it('ジャックス・オア・ベター：J 以上のペアだけが役になる', () => {
        expect(hand('SJ DJ H3 C8 SK')).toBe('jacks');
        expect(hand('SQ DQ H3 C8 SK')).toBe('jacks');
        expect(hand('SK DK H3 C8 S5')).toBe('jacks');
        expect(hand('SA DA H3 C8 S5')).toBe('jacks');
        expect(hand('S10 D10 H3 C8 SK')).toBe('none');
        expect(hand('S2 D2 H3 C8 SK')).toBe('none');
    });

    it('A は両側に使えるが、輪にはならない（Q-K-A-2-3 はストレートではない）', () => {
        expect(hand('SQ HK DA C2 S3')).toBe('none');
        expect(hand('S9 H10 DJ CQ SK')).toBe('straight');
    });

    it('高速版（handIndex）と、素直に書いた判定が、ランダムな手札で一致する', () => {
        // 別の書き方（並べ替えて見る）で判定する
        const naive = (five) => {
            const ranks = five.map(rankOf).sort((a, b) => a - b);
            const flush = new Set(five.map(card => Math.floor(card / 13))).size === 1;
            const counts = Object.values(ranks.reduce((m, r) => ({ ...m, [r]: (m[r] ?? 0) + 1 }), {})).sort((a, b) => b - a).join('');
            const run = ranks.every((r, i) => i === 0 || r === ranks[i - 1] + 1);
            const wheel = ranks.join() === '0,1,2,3,12';
            const straight = (run || wheel) && counts === '11111';
            if (straight && flush) return ranks[0] === 8 ? 'royal' : 'straightFlush';
            if (counts === '41') return 'four';
            if (counts === '32') return 'fullHouse';
            if (flush) return 'flush';
            if (straight) return 'straight';
            if (counts === '311') return 'three';
            if (counts === '221') return 'twoPair';
            if (counts === '2111') {
                const pair = ranks.find((r, i) => ranks.indexOf(r) !== i);
                return pair >= 9 ? 'jacks' : 'none';
            }
            return 'none';
        };
        for (let i = 0; i < 3000; i++) {
            const five = handDeck(7, i).slice(0, 5);
            expect(HANDS[handIndex(...five)]).toBe(naive(five));
        }
    });
});

describe('配当', () => {
    it('9/6 のフルペイ：賭け枚数に比例し、ロイヤルフラッシュは5枚賭けで4000', () => {
        expect(HANDS.map(id => payout(id, 1, '9/6'))).toEqual([250, 50, 25, 9, 6, 4, 3, 2, 1, 0]);
        expect(payout('royal', 4, '9/6')).toBe(1000);
        expect(payout('royal', 5, '9/6')).toBe(4000);
        expect(payout('fullHouse', 5, '9/6')).toBe(45);
        expect(payout('jacks', 3)).toBe(3);
    });

    it('配当表は 9/6・8/5・7/5。知らない名前は 9/6', () => {
        expect(Object.keys(PAYTABLES)).toEqual(['9/6', '8/5', '7/5']);
        expect([PAYTABLES['8/5'].fullHouse, PAYTABLES['8/5'].flush, PAYTABLES['7/5'].fullHouse, PAYTABLES['7/5'].flush]).toEqual([8, 5, 7, 5]);
        expect(normalizePaytable('x')).toBe('9/6');
        expect(normalizeRounds(7)).toBe(100);
        expect(normalizeRounds('200')).toBe(200);
    });
});

describe('1回の流れ', () => {
    it('配ると賭けた分が引かれ、5枚が配られる。同じシード・同じハンドなら同じ札', () => {
        const a = createGame({ seed: 5 });
        const b = createGame({ seed: 5 });
        expect(a.credits).toBe(START_CREDITS);
        applyCommand(a, { type: 'deal', bet: 3 });
        applyCommand(b, { type: 'deal', bet: 3 });
        expect(a.cards).toEqual(b.cards);
        expect(a.cards).toHaveLength(5);
        expect(a.credits).toBe(START_CREDITS - 3);
        expect(a.phase).toBe('hold');
    });

    it('引き換えると、残した札はそのまま、ほかは山札の次の札になる', () => {
        const game = createGame({ seed: 11 });
        applyCommand(game, { type: 'deal', bet: 1 });
        const dealt = game.cards.slice();
        const deck = game.deck.slice();
        const result = applyCommand(game, { type: 'draw', holds: [1, 3] });
        expect(result.ok).toBe(true);
        expect(game.cards[1]).toBe(dealt[1]);
        expect(game.cards[3]).toBe(dealt[3]);
        expect([game.cards[0], game.cards[2], game.cards[4]]).toEqual([deck[5], deck[6], deck[7]]);
        expect(new Set(game.cards).size).toBe(5);
    });

    it('配当は、引き換えたあとの役と賭け枚数で決まり、クレジットに入る', () => {
        let found = 0;
        for (let seed = 0; seed < 300 && found < 5; seed++) {
            const game = createGame({ seed });
            applyCommand(game, { type: 'deal', bet: 2 });
            applyCommand(game, { type: 'draw', holds: [] });
            const win = payout(evaluateHand(game.cards), 2);
            expect(game.credits).toBe(START_CREDITS - 2 + win);
            expect(game.result.payout).toBe(win);
            if (win > 0) found++;
        }
        expect(found).toBeGreaterThan(0);
    });

    it('正しくない操作は受けつけない（局面は変わらない）', () => {
        const game = createGame({ seed: 1 });
        const bad = [
            { type: 'draw', holds: [] }, { type: 'collect' }, { type: 'double', pick: 0 },
            { type: 'deal', bet: 0 }, { type: 'deal', bet: 6 }, { type: 'deal', bet: 1.5 }, { type: 'nothing' }
        ];
        for (const command of bad) {
            const before = JSON.stringify(game);
            expect(applyCommand(game, command).ok).toBe(false);
            expect(JSON.stringify(game)).toBe(before);
        }
        applyCommand(game, { type: 'deal', bet: 1 });
        for (const holds of [[5], [-1], [1, 1], 'x', [0.5]]) expect(applyCommand(game, { type: 'draw', holds }).ok).toBe(false);
        expect(applyCommand(game, { type: 'deal', bet: 1 }).ok).toBe(false);
    });

    it('クレジットより多くは賭けられない', () => {
        const game = createGame({ seed: 1, credits: 3 });
        expect(applyCommand(game, { type: 'deal', bet: 4 }).ok).toBe(false);
        expect(applyCommand(game, { type: 'deal', bet: 3 }).ok).toBe(true);
    });
});

describe('終わり', () => {
    const playAll = (game, bet = 5, holds = []) => {
        while (game.phase !== 'over') {
            if (game.phase === 'ready') applyCommand(game, { type: 'deal', bet: Math.min(bet, game.credits) });
            else if (game.phase === 'hold') applyCommand(game, { type: 'draw', holds });
            else applyCommand(game, { type: 'collect' });
        }
        return game;
    };

    it('決めた回数で終わる', () => {
        const game = playAll(createGame({ seed: 3, rounds: 50 }), 1);
        expect(game.hand).toBe(50);
        expect(game.history).toHaveLength(50);
        expect(game.phase).toBe('over');
        expect(applyCommand(game, { type: 'deal', bet: 1 }).ok).toBe(false);
    });

    it('クレジットが尽きたら、回数が残っていても終わる', () => {
        const game = createGame({ seed: 4, rounds: 200, credits: 7 });
        playAll(game, 5, []);
        expect(game.phase).toBe('over');
        expect(game.credits < 1 || game.hand === 200).toBe(true);
        expect(game.won).toBe(false);
    });

    it('最後のクレジットが初めより多ければ勝ち', () => {
        const game = playAll(createGame({ seed: 8, rounds: 50 }), 1);
        expect(game.won).toBe(game.credits > START_CREDITS);
        // 勝ちが出る組み合わせも、見つけて確かめる（賭け1・全引き換えで、勝つシードを探す）
        let winner = null;
        for (let seed = 0; seed < 400 && !winner; seed++) {
            const g = playAll(createGame({ seed, rounds: 50 }), 1);
            if (g.credits > START_CREDITS) winner = g;
        }
        expect(winner?.won).toBe(true);
    });
});

describe('ダブルアップ', () => {
    // 勝つ手（配当が出る配札）を見つけて、ダブルアップの局面にする
    function winning(options = {}) {
        for (let seed = 0; seed < 2000; seed++) {
            const game = createGame({ seed, double: true, ...options });
            applyCommand(game, { type: 'deal', bet: 2 });
            applyCommand(game, { type: 'draw', holds: [0, 1, 2, 3, 4] }); // 配られた5枚のまま
            if (game.phase === 'win') return game;
        }
        throw new Error('勝つ配札が見つからない');
    }

    it('設定が切れていれば、勝ってもそのまま受け取る', () => {
        for (let seed = 0; seed < 2000; seed++) {
            const game = createGame({ seed, double: false });
            applyCommand(game, { type: 'deal', bet: 2 });
            applyCommand(game, { type: 'draw', holds: [0, 1, 2, 3, 4] });
            expect(game.phase).not.toBe('win');
            if (game.result.payout > 0) {
                expect(game.credits).toBe(START_CREDITS - 2 + game.result.payout);
                return;
            }
        }
    });

    it('勝つと、配当はまだクレジットに入らず、受け取るかダブルアップを選ぶ', () => {
        const game = winning();
        expect(game.pending).toBeGreaterThan(0);
        expect(game.credits).toBe(START_CREDITS - 2);
        const win = game.pending;
        applyCommand(game, { type: 'collect' });
        expect(game.credits).toBe(START_CREDITS - 2 + win);
        expect(game.phase).toBe('ready');
        expect(game.history.at(-1)).toMatchObject({ payout: win, doubled: 0 });
    });

    it('高い方を当てれば2倍・外せば0・同じ数字は引き分け（札はシードで決まる）', () => {
        const seen = new Set();
        for (let seed = 0; seed < 3000 && seen.size < 3; seed++) {
            const game = createGame({ seed, double: true });
            applyCommand(game, { type: 'deal', bet: 1 });
            applyCommand(game, { type: 'draw', holds: [0, 1, 2, 3, 4] });
            if (game.phase !== 'win') continue;
            const pair = [game.deck[10], game.deck[11]];
            const before = game.pending;
            const pick = rankOf(pair[0]) >= rankOf(pair[1]) ? 0 : 1;
            const { events } = applyCommand(game, { type: 'double', pick });
            const outcome = events.find(e => e.type === 'double').result;
            expect(game.duel.cards).toEqual(pair);
            const expected = rankOf(pair[pick]) === rankOf(pair[1 - pick]) ? 'push' : 'win';
            expect(outcome).toBe(expected);
            seen.add(outcome);
            if (outcome === 'win') {
                expect(game.pending === before * 2 || game.phase !== 'win').toBe(true);
                expect(game.credits).toBe(START_CREDITS - 1 + (game.phase === 'win' ? 0 : before * 2));
            } else {
                expect(game.pending).toBe(before); // 引き分けは、配当がそのまま
                expect(game.phase).toBe('win');
            }
        }
        expect(seen.has('win')).toBe(true);
    });

    it('外すと配当は0になり、ハンドが終わる', () => {
        for (let seed = 0; seed < 3000; seed++) {
            const game = createGame({ seed, double: true });
            applyCommand(game, { type: 'deal', bet: 1 });
            applyCommand(game, { type: 'draw', holds: [0, 1, 2, 3, 4] });
            if (game.phase !== 'win') continue;
            const pair = [game.deck[10], game.deck[11]];
            if (rankOf(pair[0]) === rankOf(pair[1])) continue;
            const pick = rankOf(pair[0]) < rankOf(pair[1]) ? 0 : 1; // わざと低い方
            const { events } = applyCommand(game, { type: 'double', pick });
            expect(events.find(e => e.type === 'double').result).toBe('lose');
            expect(game.credits).toBe(START_CREDITS - 1);
            expect(game.phase).toBe('ready');
            expect(game.history.at(-1).payout).toBe(0);
            return;
        }
        throw new Error('見つからない');
    });

    it(`続けられるのは${DOUBLE_LIMIT}回まで。上限で自動で受け取る`, () => {
        for (let seed = 0; seed < 4000; seed++) {
            const game = createGame({ seed, double: true });
            applyCommand(game, { type: 'deal', bet: 1 });
            applyCommand(game, { type: 'draw', holds: [0, 1, 2, 3, 4] });
            if (game.phase !== 'win') continue;
            // 毎回、高い方を選ぶ（引き分けも続く）
            let guard = 0;
            while (game.phase === 'win' && guard++ < 20) {
                const at = 10 + game.doubles * 2;
                const pick = rankOf(game.deck[at]) >= rankOf(game.deck[at + 1]) ? 0 : 1;
                applyCommand(game, { type: 'double', pick });
            }
            expect(game.doubles <= DOUBLE_LIMIT).toBe(true);
            expect(game.phase).not.toBe('win');
            if (game.history.at(-1).doubled === DOUBLE_LIMIT) {
                expect(applyCommand(game, { type: 'double', pick: 0 }).ok).toBe(false);
                return;
            }
        }
    });
});

describe('今日の問題の固定', () => {
    it('賭けは固定で、別の枚数は受けつけない。ダブルアップは入らない', () => {
        const game = createGame({ seed: 1, rounds: 10, fixedBet: 5, double: true });
        expect(game.double).toBe(false);
        expect(applyCommand(game, { type: 'deal', bet: 3 }).ok).toBe(false);
        expect(applyCommand(game, { type: 'deal', bet: 5 }).ok).toBe(true);
    });
});
