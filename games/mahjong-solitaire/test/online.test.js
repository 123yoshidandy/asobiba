import { testOnline } from 'test-kit/online.js';
import { testSoloRace } from '../../../packages/solo-race-kit/testing.js';
import definition from '../server/src/game-definition.js';
import adapter from '../public/js/race-adapter.js';

// 人間は2人（既定の最小人数）。手は定義の CPU（試験の道具のときだけ、人の席の記録をのばした操作を作る）に選ばせる。全員が同時に遊ぶので、どの席もいつでも打てる
testOnline({ definition });
testSoloRace({ definition, adapter });
