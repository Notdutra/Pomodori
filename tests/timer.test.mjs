import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applySettings,
  initialTimer,
  loadSettings,
  resetTimer,
  tick,
  toggle,
} from '../src/lib/timer.ts';

const settings = {
  focusDuration: 1500,
  breakDuration: 300,
  restDuration: 900,
  restInterval: 4,
  autoStartBreaks: false,
  autoStartPomodori: false,
  soundEnabled: true,
  alarmSound: '/sounds/alarm_1.wav',
};

test('editing a sound or a different duration keeps a paused countdown', () => {
  const running = toggle(initialTimer(settings), settings, 1000);
  const paused = toggle(running, settings, 6000);
  const edited = { ...settings, soundEnabled: false, breakDuration: 600 };
  const timer = applySettings(paused, settings, edited);
  assert.equal(timer.remaining, 1495000);
  const resumed = toggle(timer, edited, 24000);
  assert.equal(resumed.deadline, 1519000);
  assert.equal(tick(resumed, edited, resumed.deadline).remaining, 600000);
});

test('editing only the active duration resets an in-flight timer', () => {
  const running = toggle(initialTimer(settings), settings, 1000);
  const edited = { ...settings, focusDuration: 600 };
  const timer = applySettings(running, settings, edited);
  assert.equal(timer.deadline, null);
  assert.equal(timer.remaining, 600000);
  assert.equal(tick(timer, edited, running.deadline).sessions, 0);
});

test('a throttled clock expires precisely once', () => {
  const running = toggle(initialTimer(settings), settings, 0);
  const finished = tick(running, settings, 2000000);
  assert.equal(finished.mode, 'break');
  assert.equal(finished.sessions, 1);
  assert.equal(finished.deadline, null);
  assert.equal(tick(finished, settings, 2000100), finished);
});

test('a pause on the deadline completes the session', () => {
  const running = toggle(initialTimer(settings), settings, 0);
  assert.equal(toggle(running, settings, running.deadline).mode, 'break');
});

test('automatic breaks, long rests and focus transitions count only focus', () => {
  const auto = { ...settings, autoStartBreaks: true, autoStartPomodori: true };
  let timer = toggle(initialTimer(auto), auto, 0);
  for (let session = 1; session <= 5; session++) {
    timer = tick(timer, auto, timer.deadline);
    assert.equal(timer.mode, session === 4 ? 'rest' : 'break');
    assert.equal(timer.sessions, session);
    assert.ok(timer.deadline);
    timer = tick(timer, auto, timer.deadline);
    assert.equal(timer.mode, 'focus');
    assert.equal(timer.sessions, session);
    assert.equal(timer.completions, session * 2);
  }
  const reset = resetTimer(timer, auto);
  assert.equal(reset.deadline, null);
  assert.equal(reset.sessions, 5);
});

test('partial and corrupt saved settings cannot cause a broken countdown', () => {
  assert.deepEqual(loadSettings(null, settings), settings);
  assert.deepEqual(
    loadSettings(
      { restInterval: 0, focusDuration: -1, soundEnabled: false },
      settings
    ),
    { ...settings, soundEnabled: false }
  );
});

test('late callbacks carry elapsed time through automatic phases', () => {
  const auto = { ...settings, autoStartBreaks: true, autoStartPomodori: true };
  const start = toggle(initialTimer(auto), auto, 0);
  const minute = 60000;
  const duringBreak = tick(start, auto, 26 * minute);
  assert.equal(duringBreak.mode, 'break');
  assert.equal(duringBreak.remaining, 4 * minute);
  const nextFocus = tick(start, auto, 32 * minute);
  assert.equal(nextFocus.mode, 'focus');
  assert.equal(nextFocus.remaining, 23 * minute);
  assert.equal(nextFocus.sessions, 1);
  assert.equal(nextFocus.completions, 2);
  const longRest = tick(start, auto, 120 * minute);
  assert.equal(longRest.mode, 'rest');
  assert.equal(longRest.remaining, 10 * minute);
  assert.equal(longRest.sessions, 4);
});

test('catch-up stops on the first manual phase even after hours away', () => {
  const autoBreak = { ...settings, autoStartBreaks: true };
  const start = toggle(initialTimer(autoBreak), autoBreak, 0);
  const stopped = tick(start, autoBreak, 36000000);
  assert.equal(stopped.mode, 'focus');
  assert.equal(stopped.sessions, 1);
  assert.equal(stopped.completions, 2);
  assert.equal(stopped.deadline, null);
  assert.equal(stopped.remaining, 1500000);
});
