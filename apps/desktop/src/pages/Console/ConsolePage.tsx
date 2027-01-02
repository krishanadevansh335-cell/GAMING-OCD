import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Gamepad2, LayoutGrid, Play, SlidersHorizontal } from 'lucide-react';
import { Artwork } from '../../components/Artwork';
import { gameCoverUrl, isArtworkReference } from '../../services/artwork';
import { displayFontForGame } from '../../services/adaptiveTypography';
import { describeLaunchOutcome } from '../../services/libraryModel.mjs';
import { useAppearanceStore } from '../../stores/useAppearanceStore';
import { useGameStore } from '../../stores/useGameStore';
import { directionalTarget, padDirection, type Direction } from './consoleNavigation';
import { preferredGamepad, readDevicePreferences } from '../../services/devicePreferences';
import { musicControllerAction, musicControllerEnabled } from '../../components/music/musicController';

function moveFocus(root: HTMLElement, direction: Direction) {
  const items = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-console-nav]:not(:disabled)'))
    .filter(item => item.getClientRects().length > 0);
  const current = document.activeElement as HTMLButtonElement;
  if (!items.includes(current)) { items[0]?.focus(); return; }
  const candidates = items.filter(item => item !== current);
  const index = directionalTarget(current.getBoundingClientRect(), candidates.map(item => item.getBoundingClientRect()), direction);
  if (index >= 0) candidates[index].focus();
}

function useConsoleNavigation(root: React.RefObject<HTMLDivElement>, onExit: () => void) {
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    (element.querySelector<HTMLButtonElement>('.gcc-console-primary') ?? element.querySelector<HTMLButtonElement>('[data-console-nav]'))?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const directions: Record<string, Direction> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
      if (event.key === 'Escape' || event.key === 'Backspace') { event.preventDefault(); onExit(); }
      else if (directions[event.key]) { event.preventDefault(); moveFocus(element, directions[event.key]); }
    };
    let frame = 0;
    let lastMove = 0;
    let previousButtons: boolean[] = [];
    let previousPad: string | null = null;
    const devicePreferences = readDevicePreferences();
    const poll = (time: number) => {
      let pad: Gamepad | undefined;
      try {
        pad = preferredGamepad(Array.from(navigator.getGamepads?.() ?? []), devicePreferences.preferredPad);
      } catch {
        // Some webviews restrict Gamepad access. Keyboard navigation remains available.
      }
      if (pad) {
        const buttons = pad.buttons.map(button => button.pressed);
        if (musicControllerEnabled() && musicControllerAction(buttons)) {
          previousButtons = buttons;
          frame = window.requestAnimationFrame(poll);
          return;
        }
        const identity = `${pad.index}:${pad.id}`;
        if (previousPad !== identity) {
          previousPad = identity;
          previousButtons = buttons;
        }
        if (buttons[1] && !previousButtons[1]) { onExit(); return; }
        if (buttons[0] && !previousButtons[0]) {
          const focused = document.activeElement;
          if (focused instanceof HTMLButtonElement && element.contains(focused)) focused.click();
        }
        const x = pad.axes[0] ?? 0;
        const y = pad.axes[1] ?? 0;
        const direction = padDirection(buttons, x, y, devicePreferences.deadzone);
        if (direction && time - lastMove > 180) { moveFocus(element, direction); lastMove = time; }
        previousButtons = buttons;
      } else { previousButtons = []; previousPad = null; }
      frame = window.requestAnimationFrame(poll);
    };
    frame = window.requestAnimationFrame(poll);
    window.addEventListener('keydown', onKey);
    return () => { window.cancelAnimationFrame(frame); window.removeEventListener('keydown', onKey); };
  }, [root, onExit]);
}

export function ConsolePage({ onExit, notice }: { onExit: () => void; notice: string }) {
  const root = useRef<HTMLDivElement>(null);
  const games = useGameStore(s => s.games);
  const launch = useGameStore(s => s.launchCurrentGame);
  const setActiveTab = useGameStore(s => s.setActiveTab);
  const setSelectedGame = useGameStore(s => s.setSelectedGame);
  const typography = useAppearanceStore(s => s.typography);
  const playable = useMemo(() => games.filter(game => game.is_installed && game.launch_action.kind !== 'unsupported'), [games]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [launching, setLaunching] = useState(false);
  const selected = playable.find(game => game.id === selectedId) ?? playable[0];
  const background = isArtworkReference(selected?.metadata?.background_art)
    ? selected.metadata.background_art : selected ? gameCoverUrl(selected) : undefined;
  useConsoleNavigation(root, onExit);

  function desktopPage(tab: string) { setActiveTab(tab); onExit(); }
  async function launchSelected(id = selected?.id) {
    if (!id || launching) return;
    setLaunching(true);
    setMessage('');
    try { setMessage(describeLaunchOutcome(await launch(id))); }
    catch (error) { setMessage(String(error)); }
    finally { setLaunching(false); }
  }

  return <div className="gcc-console" ref={root}>
    <div className="gcc-console-background" aria-hidden="true">
      {background && <Artwork key={background} src={background} className="gcc-console-backdrop" />}
    </div>
    <div className="gcc-console-content">
      <header className="gcc-console-header">
        <span className="gcc-console-brand"><Gamepad2 size={25} /> ONYX LUNCHER <small>Console</small></span>
        <button data-console-nav className="gcc-console-quiet" onClick={onExit}><ArrowLeft size={17} /> Desktop Mode</button>
      </header>
      <main className="gcc-console-main">
        <section className="gcc-console-feature" aria-label="Selected game">
          <p className="gcc-console-kicker">{selected ? `Game library · ${selected.platform}` : 'Game library'}</p>
          <h1 className="gcc-console-title" style={{ fontFamily: selected ? displayFontForGame(selected, typography) : undefined }}>
            {selected?.title ?? 'Your game library'}
          </h1>
          <p className="gcc-console-description">{selected?.metadata?.description || (selected ? 'Ready to launch from your local library.' : 'Add or scan for installed games in Desktop Mode.')}</p>
          <div className="gcc-console-actions">
            {selected ? <>
              <button data-console-nav className="gcc-console-primary" disabled={launching} onClick={() => void launchSelected()}><Play size={18} fill="currentColor" /> {launching ? 'Launching…' : 'Play'}</button>
              <button data-console-nav className="gcc-console-quiet" onClick={() => { setSelectedGame(selected); desktopPage('profiles'); }}><SlidersHorizontal size={17} /> Game details</button>
            </> : <button data-console-nav className="gcc-console-primary" onClick={() => desktopPage('library')}><LayoutGrid size={17} /> Open library</button>}
          </div>
          {(message || notice) && <p role="status" className="gcc-console-message">{message || notice}</p>}
        </section>
        <section className="gcc-console-library" aria-label="Installed games">
          <div className="gcc-console-library-heading"><h2>Installed games</h2><span>{playable.length} games</span></div>
          {playable.length ? <div className="gcc-console-cards">
            {playable.map(game => {
              const cover = gameCoverUrl(game);
              return <button key={game.id} data-console-nav className={`gcc-console-card ${selected?.id === game.id ? 'is-selected' : ''}`}
                aria-label={"Select " + game.title} onFocus={() => setSelectedId(game.id)} onClick={() => {
                  setSelectedId(game.id);
                  root.current?.querySelector<HTMLButtonElement>('.gcc-console-primary')?.focus();
                }}>
                <span className="gcc-console-card-art"><Gamepad2 size={30} aria-hidden="true" />{cover && <Artwork src={cover} />}</span>
                <span className="gcc-console-card-title">{game.title}</span>
                <span className="gcc-console-card-platform">{game.platform}</span>
              </button>;
            })}
          </div> : <p className="gcc-console-empty">No launchable installed games found.</p>}
        </section>
      </main>
      <footer className="gcc-console-footer">
        <span><b>A</b> Activate <b>B</b> Desktop</span>
        <span>Arrow keys to navigate</span>
        <button data-console-nav className="gcc-console-quiet" onClick={() => desktopPage('library')}>Manage library <ArrowRight size={15} /></button>
      </footer>
    </div>
  </div>;
}
