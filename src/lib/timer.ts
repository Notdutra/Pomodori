import type { Settings } from '../components/types';

export type TimerMode = 'focus' | 'break' | 'rest';

export interface TimerState {
  mode: TimerMode;
  previousMode: TimerMode;
  deadline: number | null;
  remaining: number;
  sessions: number;
  completions: number;
}

export function durationMs(mode: TimerMode, settings: Settings) {
  return settings[`${mode}Duration`] * 1000;
}

export function initialTimer(settings: Settings): TimerState {
  return {
    mode: 'focus',
    previousMode: 'focus',
    deadline: null,
    remaining: durationMs('focus', settings),
    sessions: 0,
    completions: 0,
  };
}

export function resetTimer(
  timer: TimerState,
  settings: Settings,
  mode = timer.mode
): TimerState {
  return {
    ...timer,
    mode,
    previousMode: timer.mode,
    deadline: null,
    remaining: durationMs(mode, settings),
  };
}

// Keep the active session intact when only sounds, auto-start or a different
// mode's duration changes.
export function applySettings(
  timer: TimerState,
  before: Settings,
  after: Settings
) {
  return durationMs(timer.mode, before) === durationMs(timer.mode, after)
    ? timer
    : resetTimer(timer, after);
}

export function tick(
  timer: TimerState,
  settings: Settings,
  now: number
): TimerState {
  // A suspended tab can miss multiple boundaries. Anchor each automatic
  // phase to the previous deadline and stop at the first manual start.
  let current = timer;
  while (current.deadline !== null && now >= current.deadline) {
    const focused = current.mode === 'focus';
    const sessions = current.sessions + (focused ? 1 : 0);
    const nextMode = !focused
      ? 'focus'
      : sessions % settings.restInterval === 0
        ? 'rest'
        : 'break';
    const next = resetTimer(current, settings, nextMode);
    const autoStart = focused
      ? settings.autoStartBreaks
      : settings.autoStartPomodori;
    current = {
      ...next,
      sessions,
      completions: current.completions + 1,
      deadline: autoStart ? current.deadline + next.remaining : null,
    };
  }
  return current.deadline === null
    ? current
    : { ...current, remaining: current.deadline - now };
}

export function toggle(
  timer: TimerState,
  settings: Settings,
  now: number
): TimerState {
  if (timer.deadline === null)
    return { ...timer, deadline: now + timer.remaining };
  // Pause can arrive just after zero but before the scheduled tick.
  if (now >= timer.deadline) return tick(timer, settings, now);
  return { ...timer, deadline: null, remaining: timer.deadline - now };
}

export function loadSettings(value: unknown, defaults: Settings): Settings {
  if (!value || typeof value !== 'object') return defaults;
  const saved = value as Partial<Settings>;
  const settings = { ...defaults };
  for (const key of [
    'focusDuration',
    'breakDuration',
    'restDuration',
  ] as const) {
    const duration = saved[key];
    const max = key === 'breakDuration' ? 1800 : 3600;
    if (
      typeof duration === 'number' &&
      duration >= 60 &&
      duration <= max &&
      duration % 60 === 0
    ) {
      settings[key] = duration;
    }
  }
  const interval = saved.restInterval;
  if (
    typeof interval === 'number' &&
    Number.isInteger(interval) &&
    interval >= 2 &&
    interval <= 10
  ) {
    settings.restInterval = interval;
  }
  for (const key of [
    'soundEnabled',
    'autoStartBreaks',
    'autoStartPomodori',
  ] as const) {
    if (typeof saved[key] === 'boolean') settings[key] = saved[key];
  }
  if (
    typeof saved.alarmSound === 'string' &&
    /^\/sounds\/alarm_[1-7]\.wav$/.test(saved.alarmSound)
  ) {
    settings.alarmSound = saved.alarmSound;
  }
  return settings;
}
