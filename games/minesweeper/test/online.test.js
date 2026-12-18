import { testOnline } from 'test-kit/online.js';
import { testSoloRace } from '../../../packages/solo-race-kit/testing.js';
import definition from '../server/src/game-definition.js';
import adapter from '../public/js/race-adapter.js';

// オンラインは人間同士（最小の人間数は既定の2人。minHumans は宣言しない）
testOnline({ definition });

// 人間1人＋CPU では始められないこと（need_humans）は game-definition.test.js で確かめる
testSoloRace({ definition, adapter });
