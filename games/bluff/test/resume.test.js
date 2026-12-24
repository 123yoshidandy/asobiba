import { describeResume } from 'test-kit/resume.js';
import { createMovePicker } from 'test-kit/picker.js';
import LocalGameController, { loadSavedGame, peekSavedGame } from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';

const picker = createMovePicker({ definition });
// 結果の画面は、人が残っていれば、人が「次のラウンド」を押して進める
const move = (controller, seat) => {
    const game = controller.game;
    if (game.phase === 'reveal') return game.players[seat].dice.length ? { type: 'next' } : null;
    return picker.moveFor({ game: JSON.parse(JSON.stringify(game.persist())), players: [] }, seat);
};

describeResume({ Controller: LocalGameController, loadSaved: loadSavedGame, peekSaved: peekSavedGame, definition, move });
