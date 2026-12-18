import { testOnline } from 'test-kit/online.js';
import { testSoloRace } from '../../../packages/solo-race-kit/testing.js';
import definition from '../server/src/game-definition.js';
import adapter from '../public/js/race-adapter.js';

// 手は定義の CPU（試験の道具のときだけ、人の席の記録をのばした操作を作る）に選ばせる。全員が同時に遊ぶので、どの席もいつでも打てる
// 最小の人間の数は既定の2（CPU だけを足しても始められない）
testOnline({ definition });
// 人間1人＋CPU では始められないこと（need_humans）は game-definition.test.js で確かめる
testSoloRace({ definition, adapter });
