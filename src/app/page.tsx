'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import {
  applySettings,
  durationMs,
  initialTimer,
  loadSettings,
  resetTimer,
  tick,
  toggle,
  type TimerMode,
} from '@/lib/timer';
import { soundManager } from '@/lib/sounds';
import type { Settings as PomodoroSettings } from '@/components/types';
import { Play, Pause, RotateCcw, Settings } from 'lucide-react';
import { TimerDisplay } from '@/components/TimerDisplay';
import { ModeSelector } from '@/components/ModeSelector';
import { SettingsPanel } from '@/components/SettingsPanel';
import { TomatoIcon } from '@/components/TomatoIcon';
import { BackgroundController } from '@/components/BackgroundController';
import { usePlaySound } from '@/lib/useSounds';
import { useSafeLocalStorage } from '@/lib/useSafeLocalStorage';
import { ErrorBoundary } from '@/components/ErrorBoundary';

export type { TimerMode } from '@/lib/timer';

// ===== DEFAULT SETTINGS (used if nothing in localStorage) =====
const defaultSettings: PomodoroSettings = {
  focusDuration: 25 * 60, // default focus has 25 minutes in seconds
  breakDuration: 5 * 60, // default break has 5 minutes in seconds
  restDuration: 15 * 60, // default rest has 15 minutes in seconds
  restInterval: 4, // this is how many focus sessions to auto switch to rest, default at 4
  soundEnabled: true, // default sound enabled
  alarmSound: '/sounds/alarm_1.wav', // Default selected alarm
  autoStartBreaks: false, // default not to auto start breaks
  autoStartPomodori: false, // default not to auto start pomodori
};

const parseSettings = (value: unknown) => loadSettings(value, defaultSettings);

// ===== PURE HELPER: Figure out animation direction for background transitions =====
const getTransitionDirectionHelper = (from: TimerMode, to: TimerMode) => {
  const order = ['focus', 'break', 'rest'];
  const fromIdx = order.indexOf(from);
  const toIdx = order.indexOf(to);
  if (fromIdx === toIdx) return 'none';
  return toIdx > fromIdx ? 'right' : 'left';
};

export default function Timer() {
  // ===== ALL HOOKS FIRST - NO EXCEPTIONS =====
  const [settings, setSettings, settingsError, settingsLoaded] =
    useSafeLocalStorage('pomodori-settings', defaultSettings, parseSettings);
  useEffect(() => {
    if (settingsError) console.error('Settings error:', settingsError);
  }, [settingsError]);
  if (!settingsLoaded) return null;
  return <TimerPanel settings={settings} setSettings={setSettings} />;
}

function TimerPanel({
  settings,
  setSettings,
}: {
  settings: PomodoroSettings;
  setSettings: (settings: PomodoroSettings) => void;
}) {
  const [isSettingsButtonHovered, setIsSettingsButtonHovered] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [timer, setTimer] = useState(() => initialTimer(settings));
  const {
    mode,
    previousMode,
    remaining: msLeft,
    deadline,
    sessions: completedSessions,
  } = timer;
  const isRunning = deadline !== null;
  const duration = durationMs(mode, settings);
  const hasStarted = isRunning || msLeft < duration;
  const playSound = usePlaySound();
  const lastAlarm = useRef(0);

  useEffect(() => {
    soundManager.setSoundEnabled(settings.soundEnabled);
  }, [settings.soundEnabled]);

  useEffect(() => {
    if (timer.completions === lastAlarm.current) return;
    lastAlarm.current = timer.completions;
    if (settings.soundEnabled) playSound(settings.alarmSound);
  }, [
    timer.completions,
    settings.soundEnabled,
    settings.alarmSound,
    playSound,
  ]);

  // One deadline drives both visible and hidden tabs. A throttled callback
  // recomputes elapsed time instead of counting missed intervals.
  useEffect(() => {
    if (deadline === null) return;
    let timeout: number;
    const update = () => {
      window.clearTimeout(timeout);
      const now = Date.now();
      setTimer(current =>
        current.deadline === deadline ? tick(current, settings, now) : current
      );
      if (deadline > now) {
        timeout = window.setTimeout(
          update,
          Math.min(deadline - now, document.hidden ? 1000 : 100)
        );
      }
    };
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener('visibilitychange', update);
    };
  }, [deadline, settings]);

  const handleModeChange = useCallback(
    (next: TimerMode) => {
      setTimer(current =>
        current.mode === next || current.deadline !== null
          ? current
          : resetTimer(current, settings, next)
      );
    },
    [settings]
  );

  const toggleTimer = useCallback(() => {
    const now = Date.now();
    setTimer(current => toggle(current, settings, now));
    playSound(isRunning ? 'pause' : 'start');
  }, [isRunning, settings, playSound]);

  const handleReset = () => {
    setTimer(current => resetTimer(current, settings));
    playSound('reset');
  };

  // Keyboard shortcuts
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat) return;
      const active = document.activeElement;
      const isInput =
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          (active as HTMLElement).isContentEditable);
      if (!showSettings && !isInput) {
        if (active?.tagName !== 'BUTTON' && isPlayPauseKey(e)) {
          e.preventDefault();
          toggleTimer();
        }

        function isPlayPauseKey(e: KeyboardEvent) {
          return e.code === 'Space' || e.code === 'Enter' || e.key === ' ';
        }

        if (!isRunning && !showSettings) {
          if (e.code === 'ArrowLeft' || e.key === 'ArrowLeft') {
            if (mode === 'break') {
              handleModeChange('focus');
              playSound('select');
            } else if (mode === 'rest') {
              handleModeChange('break');
              playSound('select');
            }
          }
          if (e.code === 'ArrowRight' || e.key === 'ArrowRight') {
            if (mode === 'focus') {
              handleModeChange('break');
              playSound('select');
            } else if (mode === 'break') {
              handleModeChange('rest');
              playSound('select');
            }
          }
        }
      }
      if (e.code === 'Escape' || e.key === 'Escape') {
        if (showSettings) {
          if (active instanceof HTMLInputElement) active.blur();
          setShowSettings(false);
          playSound('menu');
        } else {
          setShowSettings(true);
          playSound('menu');
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showSettings, isRunning, mode, playSound, toggleTimer, handleModeChange]);

  const displaySeconds = Math.ceil(msLeft / 1000);
  useEffect(() => {
    const label = { focus: 'Focus', break: 'Break', rest: 'Rest' }[mode];
    const minutes = String(Math.floor(displaySeconds / 60)).padStart(2, '0');
    const seconds = String(displaySeconds % 60).padStart(2, '0');
    document.title = isRunning
      ? `${label} - ${minutes}:${seconds}`
      : hasStarted
        ? `${label} - Paused`
        : `Pomodori - ${label}`;
  }, [displaySeconds, mode, isRunning, hasStarted]);

  const transitionDirection = getTransitionDirectionHelper(previousMode, mode);
  const progress = Math.min(100, Math.max(0, (1 - msLeft / duration) * 100));

  // ===== JSX RETURN (UI LAYOUT) =====
  return (
    <ErrorBoundary>
      <div>
        <BackgroundController
          mode={mode}
          transitionDirection={transitionDirection}
        />
        <div
          key={mode}
          data-mode={mode} // Add data attribute for CSS targeting
          className='fixed inset-0 min-h-screen overflow-auto bg-transparent transition-colors duration-700 ease-in-out'
          style={{
            WebkitBackfaceVisibility: 'hidden',
            backfaceVisibility: 'hidden',
            willChange: 'background-image, background-color',
          }}
        >
          <div
            className='min-h-screen-safe flex flex-col items-center justify-center px-6 py-0'
            key={mode} // Force re-render on mode change for Safari
          >
            <div className='w-full sm:mb-6 sm:w-full sm:max-w-4xl lg:max-w-6xl'>
              <div className='mb-2 flex w-full items-center justify-between sm:justify-between lg:relative lg:justify-center'>
                <div className='flex items-center gap-3'>
                  <TomatoIcon
                    mode={mode}
                    className='h-14 w-14 drop-shadow-xl sm:h-16 sm:w-16'
                  />
                  <h1 className='text-4xl font-bold leading-none tracking-tight text-white drop-shadow-2xl sm:text-6xl'>
                    Pomodori
                  </h1>
                </div>
                <button
                  onClick={() => {
                    setShowSettings(true);
                    playSound('menu');
                  }}
                  onMouseEnter={() => setIsSettingsButtonHovered(true)}
                  onMouseLeave={() => setIsSettingsButtonHovered(false)}
                  className='safari-blur-fix rounded-2xl border border-white/30 bg-white/10 p-2.5 shadow-2xl backdrop-blur-xl transition-all duration-300 sm:p-3.5 lg:absolute lg:right-6 lg:top-4'
                  aria-label='Open settings'
                  style={{
                    boxShadow:
                      '0 8px 32px 0 rgba(31, 38, 135, 0.15), 0 1.5px 6px 0 rgba(0,0,0,0.10)',
                    transform: `scale(${
                      showSettings ? 0.9 : isSettingsButtonHovered ? 0.95 : 1
                    })`,
                  }}
                >
                  <Settings className='h-4 w-4 text-white/60 drop-shadow-sm sm:h-5 sm:w-5' />
                </button>
              </div>
            </div>

            <div className='w-full max-w-sm space-y-6'>
              <div className='mb-6 flex items-center justify-center'>
                <div className='safari-blur-fix-2xl flex w-full max-w-[420px] items-center justify-center rounded-3xl border border-white/40 bg-white/20 px-4 py-1.5 shadow-[0_8px_40px_0_rgba(31,38,135,0.18)] backdrop-blur-2xl transition-all duration-500'>
                  <ModeSelector
                    currentMode={mode}
                    onModeChange={handleModeChange}
                    isRunning={isRunning}
                  />
                </div>
              </div>

              <div className='mb-8 flex justify-center'>
                <div className='safari-blur-fix-2xl rounded-full border border-white/40 bg-white/20 p-2 shadow-[0_8px_40px_0_rgba(31,38,135,0.18)] backdrop-blur-2xl'>
                  <TimerDisplay
                    timeLeft={displaySeconds}
                    progress={progress}
                    mode={mode}
                    isRunning={isRunning}
                    hasStarted={!!hasStarted}
                    className='h-[min(20rem,78vw)] w-[min(20rem,78vw)] drop-shadow-xl sm:h-96 sm:w-96'
                  />
                </div>
              </div>

              <div className='safari-blur-fix-2xl mb-6 rounded-3xl border border-white/40 bg-white/20 p-4 shadow-[0_8px_40px_0_rgba(31,38,135,0.18)] backdrop-blur-2xl transition-all duration-500'>
                <div className='text-center'>
                  <p className='mb-0.5 text-xs font-medium uppercase tracking-wider text-white/80'>
                    Sessions Completed
                  </p>
                  <p className='text-lg font-bold text-white'>
                    {completedSessions}
                  </p>
                </div>
              </div>

              <div className='flex gap-4'>
                <button
                  onClick={toggleTimer}
                  className='safari-blur-fix-2xl flex flex-1 items-center justify-center gap-2 rounded-3xl border border-white/40 bg-white/20 px-0 py-4 text-base font-bold text-white shadow-[0_8px_40px_0_rgba(31,38,135,0.18)] backdrop-blur-2xl transition-all duration-300 ease-out hover:scale-[1.02] hover:bg-white/30 active:scale-[0.98]'
                >
                  {isRunning ? (
                    <>
                      <Pause className='h-5 w-5' />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play className='h-5 w-5' />
                      {hasStarted ? 'Resume' : 'Start'}
                    </>
                  )}
                </button>

                <button
                  onClick={handleReset}
                  disabled={isRunning}
                  className={`safari-blur-fix-2xl flex items-center justify-center gap-2 rounded-3xl border border-white/40 bg-white/20 px-6 py-4 text-base font-semibold text-white shadow-[0_8px_40px_0_rgba(31,38,135,0.18)] backdrop-blur-2xl transition-all duration-300 ease-out ${
                    isRunning
                      ? 'scale-95 cursor-not-allowed opacity-40 saturate-50'
                      : 'opacity-100 saturate-100 hover:scale-[1.02] hover:bg-white/30 active:scale-[0.98]'
                  } `}
                >
                  <RotateCcw className='h-5 w-5' />
                  {'Reset'}
                </button>
              </div>
            </div>
          </div>

          {showSettings && (
            <SettingsPanel
              settings={settings}
              onSettingsChange={(newSettings: PomodoroSettings) => {
                setTimer(current =>
                  applySettings(current, settings, newSettings)
                );
                setSettings(newSettings);
              }}
              onClose={() => setShowSettings(false)}
              isVisible={showSettings}
            />
          )}
        </div>
      </div>
    </ErrorBoundary>
  );
}
