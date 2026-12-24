import { testOnline } from 'test-kit/online.js';
import definition from '../server/src/game-definition.js';

// 打てる手のうち、決まった1つ（CPU はいないので、ここで選ぶ）
const suggest = (game, seat) => {
    if (!game.actors().includes(seat)) return null;
    if (game.phase === 'reveal') return { type: 'ready' };
    if (game.phase === 'vote') return { type: 'vote', target: game.targetsOf(seat)[0] };
    return { type: 'answer', choice: 0 };
};

testOnline({ definition, suggest, humans: 3 });
