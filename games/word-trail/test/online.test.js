import { testOnline } from 'test-kit/online.js';
import { testSoloRace } from '../../../packages/solo-race-kit/testing.js';
import definition from '../server/src/game-definition.js';
import adapter from '../public/js/race-adapter.js';

testOnline({ definition });
testSoloRace({ definition, adapter });
