import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// オンライン対戦のモジュールは <script> で読む作りなので、画面の段階を決める関数だけを取り出して確かめる
const code = readFileSync(new URL('../public/js/online.js', import.meta.url), 'utf8');
const NOW = 1000;
const { getOnlineStage, onlineState } = new Function('NetplayClient', 'getServerUrl', `${code}
return { getOnlineStage, onlineState };`)(class { serverNow() { return NOW; } }, () => '');

const stage = (status, game) => {
    Object.assign(onlineState, { lobby: { status, matchId: 1 }, game, gameMatchId: 1 });
    return getOnlineStage();
};

describe('オンライン対戦の画面の段階', () => {
    it('問題が終わったら、次の問題の開始時刻まで結果を見せる', () => {
        expect(stage('playing', { phase: 'playing', next: null })).toBe('playing');
        expect(stage('playing', { phase: 'roundEnd', next: { startAt: NOW + 1 } })).toBe('roundEnd');
        expect(stage('playing', { phase: 'roundEnd', next: { startAt: NOW } })).toBe('playing');
    });

    it('試合の終わりは、結果と試合終了の知らせのどちらが先に届いても、そろうまで待つ', () => {
        expect(stage('playing', { phase: 'roundEnd', next: null })).toBe('waiting');
        expect(stage('ended', { phase: 'playing', next: null })).toBe('waiting');
        expect(stage('ended', { phase: 'roundEnd', next: null })).toBe('matchEnd');
    });
});
