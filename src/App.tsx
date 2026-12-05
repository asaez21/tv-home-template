import { useCallback, useEffect, useRef, useState } from 'react';
import { useStageScale } from './hooks/useStageScale';
import { directionFor, focusEl, focusFirst, isBackKey, moveFocus } from './nav/remote';
import { Home } from './screens/Home';
import { InputsPanel } from './screens/InputsPanel';
import { QuickSettings } from './screens/QuickSettings';
import { Screensaver } from './screens/Screensaver';
import { Search } from './screens/Search';
import { Settings } from './screens/Settings';
import type { Detail } from './screens/settings/types';
import { keepScreenOn, setSaverShowing, setTakeOverHome } from './native/tvApps';
import { useUpdateChecks } from './native/update';
import { usePrefs } from './state/prefs';
import { WIDGETS_CATEGORY } from './data/settings';

type Screen = 'home' | 'settings' | 'search';

export function App() {
  const { scale, x, y } = useStageScale();
  const { prefs, toggle, setTheme, update, reset } = usePrefs();
  const [screen, setScreen] = useState<Screen>('home');
  const [quickOpen, setQuickOpen] = useState(false);
  const [inputsOpen, setInputsOpen] = useState(false);
  const [category, setCategory] = useState(0);
  const [details, setDetails] = useState<Detail[]>([]); // open settings pages, newest last
  const returnFocus = useRef<HTMLElement | null>(null);
  const [saver, setSaver] = useState(false);
  const lastInput = useRef(Date.now());

  const toggleTheme = useCallback(() => setTheme(prefs.theme === 'dark' ? 'light' : 'dark'), [prefs.theme, setTheme]);

  const openQuick = () => {
    returnFocus.current = document.activeElement as HTMLElement | null;
    setQuickOpen(true);
  };

  const openInputs = () => {
    returnFocus.current = document.activeElement as HTMLElement | null;
    setInputsOpen(true);
  };

  const openSearch = () => {
    returnFocus.current = document.activeElement as HTMLElement | null;
    setScreen('search');
  };

  const closeQuick = useCallback(() => {
    setQuickOpen(false);
    setInputsOpen(false);
    // Put focus back on whatever opened the panel (the gear button).
    requestAnimationFrame(() => {
      const target = returnFocus.current;
      if (target && target.isConnected) target.focus({ preventScroll: true });
      else focusFirst();
    });
  }, []);

  const openSettings = (cat?: number, detail?: Detail) => {
    if (cat !== undefined) setCategory(cat);
    setDetails(detail ? [detail] : []);
    setQuickOpen(false);
    setScreen('settings');
  };

  const goHome = useCallback(() => {
    setDetails([]);
    setScreen('home');
  }, []);

  const goBack = useCallback(() => {
    if (quickOpen || inputsOpen) closeQuick();
    else if (screen === 'search') {
      setScreen('home');
      // back on Home: focus the search button again
      requestAnimationFrame(() => {
        const target = returnFocus.current;
        if (target && target.isConnected) focusEl(target);
      });
    } else if (screen === 'settings' && details.length) setDetails((d) => d.slice(0, -1));
    else if (screen === 'settings') goHome();
  }, [quickOpen, inputsOpen, screen, details.length, closeQuick, goHome]);

  const unpair = useCallback(() => {
    reset();
    setCategory(0);
    goHome();
  }, [reset, goHome]);

  // a newer Ale TV on GitHub (Settings › About)
  useUpdateChecks();

  // Fire TV: whether the remote's Home button opens this screen (Settings > Home screen).
  const homeButton = prefs.toggles.homeButton !== false;
  useEffect(() => {
    setTakeOverHome(homeButton);
  }, [homeButton]);

  // Screensaver (Settings › Display): after `wait` minutes with no remote presses.
  const saverOn = !!prefs.toggles.screensaver;
  const saverWait = prefs.saver.wait;
  useEffect(() => {
    if (!saverOn) {
      setSaver(false);
      return;
    }
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible' && Date.now() - lastInput.current >= saverWait * 60_000) setSaver(true);
    }, 5000);
    return () => window.clearInterval(id);
  }, [saverOn, saverWait]);

  // For testing on the TV (from the debugger): window.tvhomeShowSaver()
  useEffect(() => {
    (window as unknown as { tvhomeShowSaver: () => void }).tvhomeShowSaver = () => setSaver(true);
  }, []);

  // While the screensaver is up, the first key only wakes the screen (it doesn't also press anything).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      lastInput.current = Date.now();
      if (!saver) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setSaver(false);
    };
    const onPointer = () => {
      lastInput.current = Date.now();
      setSaver(false);
    };
    // back in front (Home pressed, or returning from an app): start fresh, no screensaver
    const onBack = () => {
      if (document.visibilityState === 'visible') onPointer();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('tvhome-resume', onPointer);
    document.addEventListener('visibilitychange', onBack);
    setSaverShowing(saver);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('tvhome-resume', onPointer);
      document.removeEventListener('visibilitychange', onBack);
    };
  }, [saver]);

  // Keep the TV's own screensaver away while ours is in charge; after an hour of ours,
  // let the TV take over again so it can go to sleep.
  useEffect(() => {
    if (!saverOn) {
      keepScreenOn(false);
      return;
    }
    keepScreenOn(true);
    if (!saver) return;
    const id = window.setTimeout(() => keepScreenOn(false), 60 * 60_000);
    return () => window.clearTimeout(id);
  }, [saverOn, saver]);

  // The page itself must never scroll (some TV web views would push the UI off-screen).
  useEffect(() => {
    const pin = () => {
      if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
    };
    window.addEventListener('scroll', pin);
    return () => window.removeEventListener('scroll', pin);
  }, []);

  // One keyboard handler for the whole app: arrows move focus, Back goes back.
  // OK/Enter is handled by the browser, which "clicks" the focused button.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // In a text box, Backspace deletes and left/right move the cursor (until it reaches an end).
      const t = e.target;
      if (t instanceof HTMLInputElement && t.type === 'text') {
        if (e.key === 'Backspace') return;
        const atStart = t.selectionStart === 0 && t.selectionEnd === 0;
        const atEnd = t.selectionStart === t.value.length;
        if ((e.key === 'ArrowLeft' && !atStart) || (e.key === 'ArrowRight' && !atEnd)) return;
      }
      const dir = directionFor(e);
      if (dir) {
        e.preventDefault();
        moveFocus(dir);
      } else if (isBackKey(e)) {
        e.preventDefault();
        goBack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goBack]);

  return (
    <div className="stage" style={{ transform: `translate(${x}px, ${y}px) scale(${scale})` }}>
      {screen === 'home' && (
        <Home prefs={prefs} update={update} onOpenQuick={openQuick} onOpenSearch={openSearch} onOpenInputs={openInputs} onOpenApp={() => undefined} onEditWidgets={() => openSettings(WIDGETS_CATEGORY)} onOpenPage={(page, arg) => openSettings(WIDGETS_CATEGORY, { page, arg })} />
      )}
      {screen === 'settings' && (
        <Settings
          prefs={prefs}
          category={category}
          details={details}
          onCategory={(i) => {
            setCategory(i);
            setDetails([]);
          }}
          onToggle={toggle}
          onToggleTheme={toggleTheme}
          setTheme={setTheme}
          update={update}
          onOpen={(d) => setDetails((list) => [...list, d])}
          onBack={() => setDetails((list) => list.slice(0, -1))}
          onReset={unpair}
          onHome={goHome}
        />
      )}
      {screen === 'search' && <Search prefs={prefs} />}
      {inputsOpen && screen === 'home' && <InputsPanel />}
      {saver && <Screensaver prefs={prefs} />}
      {quickOpen && screen === 'home' && (
        <QuickSettings
          prefs={prefs}
          onToggle={toggle}
          onToggleTheme={toggleTheme}
          onAllSettings={(cat, page) => openSettings(cat, page ? { page } : undefined)}
        />
      )}
    </div>
  );
}
