import { testOnline } from 'test-kit/online.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest, leaveContinues: true });
