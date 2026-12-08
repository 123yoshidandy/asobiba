// 遊んだ履歴を以前の数から補う計画（scripts/history-backfill.mjs）のテスト
// 使い方: node --test scripts/history-backfill.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    createRandom, outcomeList, countsOfItem, subtractExisting, planBackfill, summarizePlan, marshal, unmarshal, DEFAULT_END, coopGamesOf
} from './history-backfill.mjs';

// StatsTable の USER# の項目の形（数は N）
const kazuki = {
    pk: 'USER#かずき', name: 'かずき', favorites: ['azul'],
    'on|azul|p': 8, 'on|azul|w': 6, 'on|azul|l': 2,
    'v|azul|h|まゆん|p': 8, 'v|azul|h|まゆん|w': 6, 'v|azul|h|まゆん|l': 2,
    'on|draftosaurus|p': 30, 'on|draftosaurus|w': 14, 'on|draftosaurus|l': 14, 'on|draftosaurus|d': 1,
    'v|draftosaurus|h|まゆん|p': 28, 'v|draftosaurus|h|まゆん|w': 14, 'v|draftosaurus|h|まゆん|l': 14,
    'v|draftosaurus|c|CPU1|p': 28,
    'off|chess|p': 3, 'off|chess|w': 1, 'off|chess|l': 1,
    'on|pandemic|p': 2, 'on|pandemic|w': 1, 'on|pandemic|l': 1,
    't|chess': 123
};
const mayun = {
    pk: 'USER#まゆん', name: 'まゆん',
    'on|azul|p': 8, 'on|azul|w': 2, 'on|azul|l': 6,
    'v|azul|h|かずき|p': 8, 'v|azul|h|かずき|w': 2, 'v|azul|h|かずき|l': 6,
    'on|draftosaurus|p': 28, 'on|draftosaurus|w': 14, 'on|draftosaurus|l': 14,
    'v|draftosaurus|h|かずき|p': 28, 'v|draftosaurus|h|かずき|w': 14, 'v|draftosaurus|h|かずき|l': 14,
    'on|pandemic|p': 2, 'on|pandemic|w': 1, 'on|pandemic|l': 1
};
const implementedAt = { azul: Date.parse('2026-11-25T19:25:21+09:00'), draftosaurus: Date.parse('2026-11-25T19:25:23+09:00'), chess: Date.parse('2026-11-25T19:25:22+09:00'), pandemic: Date.parse('2026-11-26T10:00:00+09:00') };
const make = (overrides = {}) => planBackfill({ users: [countsOfItem(kazuki), countsOfItem(mayun)], implementedAt, coopGames: new Set(['pandemic']), ...overrides });

test('乱数はシードで決まり、結果の並びは数がちょうど同じ', () => {
    const a = createRandom(1);
    const b = createRandom(1);
    assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
    const list = outcomeList({ plays: 10, wins: 3, losses: 4, draws: 1 }, createRandom(2));
    assert.equal(list.length, 10);
    assert.deepEqual(['win', 'loss', 'draw', null].map((o) => list.filter((x) => x === o).length), [3, 4, 1, 2]);
    assert.throws(() => outcomeList({ plays: 1, wins: 2 }, createRandom(1)));
});

test('利用者ごと・ゲームごと・オンライン／オフラインごとの数と勝ち負けが、記録の数とちょうど同じ', () => {
    const summary = summarizePlan(make());
    const k = summary['USER#かずき'].games;
    assert.deepEqual(k.azul.online, { plays: 8, wins: 6, losses: 2, draws: 0, vs: { まゆん: 8 } });
    assert.deepEqual(k.draftosaurus.online, { plays: 30, wins: 14, losses: 14, draws: 1, vs: { まゆん: 28 } });
    assert.deepEqual(k.chess.offline, { plays: 3, wins: 1, losses: 1, draws: 0 });
    assert.equal(k.chess.online.plays, 0);
    const m = summary['USER#まゆん'].games;
    assert.deepEqual(m.azul.online, { plays: 8, wins: 2, losses: 6, draws: 0, vs: { かずき: 8 } });
    assert.deepEqual(m.draftosaurus.online, { plays: 28, wins: 14, losses: 14, draws: 0, vs: { かずき: 28 } });
    assert.equal(summary['USER#かずき'].items, 8 + 30 + 3 + 2);
    assert.equal(summary['USER#まゆん'].items, 8 + 28 + 2);
});

test('時刻：オフラインは実装した日時、オンラインは実装した日時から終わりまでの間。全部に補った印、sk は重ならない', () => {
    const { items } = make();
    for (const item of items) {
        assert.equal(item.backfilled, true);
        if (item.mode === 'offline') assert.equal(item.at, implementedAt[item.game]);
        else assert.ok(item.at >= implementedAt[item.game] && item.at <= DEFAULT_END, `${item.game} ${item.at}`);
        assert.match(item.sk, /^\d{13}#[a-z-]+#[0-9a-f]{10}$/);
    }
    assert.equal(new Set(items.map((i) => `${i.pk}|${i.sk}`)).size, items.length);
});

test('同じ対戦は2人の履歴に同じ時刻で入り、2人の勝ち負けはなるべく食い違わない。協力は coop の印と同じ結果', () => {
    const { items } = make();
    const pairs = new Map();
    for (const item of items.filter((i) => i.rid.startsWith('backfill:pair:'))) pairs.set(item.rid, [...(pairs.get(item.rid) ?? []), item]);
    assert.equal([...pairs.values()].filter(([a]) => a.game === 'azul').length, 8);
    for (const [a, b] of pairs.values()) {
        assert.equal(a.at, b.at);
        if (a.game === 'azul') assert.notEqual(a.outcome, b.outcome); // 6勝2敗 と 2勝6敗 は、すべて勝ち↔負けで組める
        if (a.game === 'pandemic') {
            assert.equal(a.coop, true);
            assert.equal(a.outcome, b.outcome);
        }
    }
    // 協力のゲームは相手の記録がないので、組にせず、人の相手なし
    assert.ok(items.filter((i) => i.game === 'pandemic').every((i) => i.opponents.length === 0 && i.coop));
    // 相手の記録より多いオンラインの回数（draftosaurus の 2 回）は、人の相手なし
    const solo = items.filter((i) => i.pk === 'USER#かずき' && i.game === 'draftosaurus' && i.opponents.length === 0);
    assert.equal(solo.length, 2);
});

test('同じシードなら同じ計画、違うシードなら違う時刻', () => {
    assert.deepEqual(make(), make());
    assert.notDeepEqual(make().items.map((i) => i.at), make({ seed: 7 }).items.map((i) => i.at));
});

test('最後に遊んだ時刻は、まだないゲームだけ、作った中でいちばん新しい時刻', () => {
    const { lastPlayed, items } = make();
    assert.ok(!lastPlayed.some((l) => l.key === 'かずき' && l.game === 'chess')); // t|chess がある
    const azul = lastPlayed.find((l) => l.key === 'かずき' && l.game === 'azul');
    assert.equal(azul.at, Math.max(...items.filter((i) => i.pk === 'USER#かずき' && i.game === 'azul').map((i) => i.at)));
});

test('すでにある（補ったのでない）履歴の分は数から引き、実装した日時が分からないゲームは飛ばす', () => {
    const user = subtractExisting(countsOfItem(kazuki), [
        { game: 'azul', mode: 'online', outcome: 'win', opponents: ['まゆん'] },
        { game: 'azul', mode: 'online', outcome: 'win', opponents: ['まゆん'], backfilled: true }
    ]);
    assert.deepEqual(user.games.azul.online, { plays: 7, wins: 5, losses: 2, draws: 0 });
    assert.equal(user.games.azul.vs.まゆん.plays, 7);
    const warnings = [];
    subtractExisting(countsOfItem(kazuki), [{ game: 'go', mode: 'online', outcome: null }], warnings);
    assert.equal(warnings.length, 1);
    const { items, warnings: skipped } = planBackfill({ users: [countsOfItem(kazuki)], implementedAt: { azul: implementedAt.azul } });
    assert.ok(items.every((i) => i.game === 'azul'));
    assert.ok(skipped.some((w) => w.startsWith('chess:')));
});

test('DynamoDB の JSON に行き来できる', () => {
    const item = { pk: 'USER#a', at: 5, opponents: ['b'], outcome: null, backfilled: true };
    assert.deepEqual(Object.fromEntries(Object.entries(marshal(item).M).map(([k, v]) => [k, unmarshal(v)])), item);
});

test('協力のゲームは、定義の coop: true で見分ける', () => {
    const coop = coopGamesOf(['pandemic', 'azul', 'no-such-game']);
    assert.ok(coop.has('pandemic'));
    assert.ok(!coop.has('azul'));
});
