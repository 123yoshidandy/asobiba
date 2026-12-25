import { describeResume } from 'test-kit/resume.js';
import LocalGameController, { loadSavedGame, peekSavedGame } from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';

// 既定の遊び方は4人（2人は、ジャーマンホイストのときだけ）
describeResume({ players: 4, Controller: LocalGameController, loadSaved: loadSavedGame, peekSaved: peekSavedGame, definition });
