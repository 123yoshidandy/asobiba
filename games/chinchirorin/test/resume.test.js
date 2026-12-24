import { describeResume } from 'test-kit/resume.js';
import LocalGameController, { loadSavedGame, peekSavedGame } from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';

// 人がいる対戦の精算は自動で進まないので、CPU が親の回は、画面の「次の回へ」と同じ advance をここで押す
class PressNext extends LocalGameController {
    scheduleCpu() {
        super.scheduleCpu();
        if (this.game.phase !== 'settled' || this.game.parent === this.humanSeat) return;
        setTimeout(() => { if (this.game.phase === 'settled') this.advance(); }, 1000);
    }
}

describeResume({ Controller: PressNext, loadSaved: loadSavedGame, peekSaved: peekSavedGame, definition });
