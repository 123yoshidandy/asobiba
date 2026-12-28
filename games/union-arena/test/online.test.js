import { testOnline } from 'test-kit/online.js';
import { createDefinition } from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';
import { DATA } from './fixtures.js';

testOnline({ definition: createDefinition(DATA), suggest });
