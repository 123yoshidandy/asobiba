import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { testOnline } from 'test-kit/online.js';
import { testSoloRace } from '../../../packages/solo-race-kit/testing.js';
import definition from '../server/src/game-definition.js';
import adapter from '../public/js/race-adapter.js';

// 手は定義の CPU（試験の道具のときだけ、人の席の記録をのばした操作を作る）に選ばせる。全員が同時に遊ぶので、どの席もいつでも打てる
testOnline({ definition });
testSoloRace({ definition, adapter });

// online.js が設定する「ホーム」の確認の名前を、ui.js が読んでいること（名前がずれると、確認が効かない）
describe('オンライン中のホームの確認', () => {
    it('online.js が設定する ui.onlineLeave を、ui.js が読む', () => {
        const read = (f) => readFileSync(new URL(`../public/js/${f}`, import.meta.url), 'utf8');
        expect(read('online.js')).toMatch(/ui\.onlineLeave\s*=/);
        expect(read('ui.js')).toMatch(/this\.onlineLeave\(\)/);
        expect(read('ui.js')).not.toMatch(/isOnlineLeave/);
    });
});
