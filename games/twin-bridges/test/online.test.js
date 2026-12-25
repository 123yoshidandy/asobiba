import { testOnline } from 'test-kit/online.js';
import definition from '../server/src/game-definition.js';
import { chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';

testOnline({ definition, suggest: (game, seat) => chooseCpuCommand(game, seat, PROFILES.normal) });
