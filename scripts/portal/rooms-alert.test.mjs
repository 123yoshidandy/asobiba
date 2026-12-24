// 部屋ができたときの知らせの判定のテスト
// 使い方: node --test scripts/portal/rooms-alert.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALERT_COOLDOWN_MS, HIDDEN_LIMIT_MS, HIDDEN_POLL_MS, VISIBLE_POLL_MS, canAlert, createRoomWatch, isOwnRoom, noticeText, notifyNote, notifySupport, pollDelay } from './rooms-alert.js';

const room = (overrides) => ({ game: 'azul', roomCode: '1234', hostName: 'あお', createdAt: 1, ...overrides });

test('開いたときの部屋は知らせず、増えた部屋だけを1回知らせる', () => {
    const watch = createRoomWatch();
    assert.deepEqual(watch(null), []);
    assert.deepEqual(watch([room()]), []);
    const added = room({ roomCode: '5678' });
    assert.deepEqual(watch([added, room()]), [added]);
    assert.deepEqual(watch(null), []);
    assert.deepEqual(watch([]), []);
    assert.deepEqual(watch([added, room({ game: 'go' })]), []); // 消えて戻った部屋・ゲームを変えた部屋
    assert.equal(watch([room({ createdAt: 2 })]).length, 1); // 同じ番号でも、作り直した部屋
});

test('空の一覧から始めたら、最初の部屋を知らせる', () => {
    const watch = createRoomWatch();
    watch([]);
    assert.equal(watch([room()]).length, 1);
});

test('自分の部屋は、名前か参加情報で分かる', () => {
    assert.equal(isOwnRoom(room(), { name: 'あお' }), true);
    assert.equal(isOwnRoom(room(), { name: '', hasSession: (code) => code === '1234' }), true);
    assert.equal(isOwnRoom(room({ hostName: '' }), { name: '' }), false);
});

test('裏に回っている間は、通知をオンにした人だけが、時間の上限まで読み直す', () => {
    assert.equal(pollDelay({ visible: true, notify: false }), VISIBLE_POLL_MS);
    assert.equal(pollDelay({ visible: false, notify: false }), null);
    assert.equal(pollDelay({ visible: false, notify: true }), HIDDEN_POLL_MS);
    assert.equal(pollDelay({ visible: false, notify: true, hiddenFor: HIDDEN_LIMIT_MS }), null);
});

test('続けて鳴らさず、まとめて増えたら件数を添える', () => {
    assert.equal(canAlert(null, 0), true);
    assert.equal(canAlert(1000, 1000 + ALERT_COOLDOWN_MS - 1), false);
    assert.equal(canAlert(1000, 1000 + ALERT_COOLDOWN_MS), true);
    assert.deepEqual(noticeText([room(), room({ roomCode: '2' })], { azul: 'アズール' }), { title: 'アズールの部屋ができました', body: 'あお の部屋（ほか1件）' });
});

test('通知が使えるかと、その説明', () => {
    const base = { hasNotification: true, hasServiceWorker: true, permission: 'default', ios: false, standalone: false };
    assert.equal(notifySupport(base), 'ok');
    assert.equal(notifySupport({ ...base, permission: 'denied' }), 'denied');
    assert.equal(notifySupport({ ...base, hasNotification: false }), 'unsupported');
    assert.equal(notifySupport({ ...base, ios: true, hasNotification: false }), 'ios-home');
    assert.equal(notifySupport({ ...base, ios: true, standalone: true }), 'ok');
    assert.match(notifyNote('ios-home', { detail: true }), /ホーム画面/);
    assert.equal(notifyNote('ios-home'), '');
    assert.equal(notifyNote('ok'), '');
    assert.match(notifyNote('ok', { on: true }), /閉じている間/);
});
