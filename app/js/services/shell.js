/**
 * Services shell — the container the second app lives in.
 *
 * This file owns presentation only: where the services app sits, how it is
 * reached, and how the two panes are sized. It knows nothing about quizzes,
 * coins or calculators — that is `app.js`.
 *
 *   phone    a panel that slides in from the right, opened by swiping left on
 *            the feed or by the header button
 *   desktop  a docked column beside the feed, with a draggable divider
 *
 * The swipe is axis-locked: the first few pixels of movement decide whether the
 * finger is going sideways or up and down, and vertical wins ties. That is what
 * stops the panel stealing feed scroll, which is the usual way a gesture like
 * this ruins a video feed.
 */

import { mountServicesApp } from './app.js';


export function mountServicesShell(host, _scroller) {
  /* --- structure: feed | divider | panel --- */

  const divider = document.createElement('div');
  divider.className = 'pane-divider';
  divider.setAttribute('role', 'separator');
  divider.setAttribute('aria-orientation', 'vertical');
  divider.setAttribute('aria-label', 'Resize panes');
  host.appendChild(divider);

  const panel = document.createElement('aside');
  panel.className = 'panel';
  panel.setAttribute('aria-label', 'Student tools');
  panel.id = 'services';
  panel.setAttribute('aria-hidden', 'true');
  host.appendChild(panel);

  /* The way across. Visible, tappable, and it never competes with tapping a
     card — which is exactly why the swipe gesture it replaces had to go. */
  const tab = document.createElement('button');
  tab.className = 'edge-tab';
  tab.setAttribute('aria-controls', 'services');
  tab.setAttribute('aria-expanded', 'false');
  tab.setAttribute('aria-label', 'Open student tools');

  tab.innerHTML = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"
         stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="m14 6-6 6 6 6"/>
    </svg>
    <span class="edge-tab-label">Tools</span>`;
  host.appendChild(tab);

  /* The word on the handle changes with the direction it will take you. */
  const label = tab.querySelector('.edge-tab-label');

  let open = false;

  /* --- drag and double-click handle logic --- */
  let startX = 0;
  let currentX = 0;
  let isDragging = false;
  let panelWidth = 0;
  let dragStartedAt = 0;

  // 1. Grab the handle
  tab.addEventListener('pointerdown', (e) => {
    if (docked) return;
    isDragging = true;
    startX = e.clientX;
    currentX = e.clientX;              // so a tap has a delta of 0, not a stale one
    panelWidth = panel.offsetWidth;
    dragStartedAt = Date.now();

    panel.classList.add('is-dragging');
    panel.classList.remove('is-animating');
    tab.classList.add('is-grabbed');    // full opacity while held
    tab.setPointerCapture(e.pointerId); // Lock the pointer to the tab

    /* A touch drag used to die here. The browser treats an un-prevented touch
       on an element with default `touch-action` as the start of a scroll,
       takes the pointer away, and fires pointercancel — so on a phone only the
       tap survived and the drag never did. `touch-action: none` in the CSS and
       this call together keep the gesture ours. */
    e.preventDefault();
  }, { passive: false });

  // 2. Drag the handle
  tab.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    currentX = e.clientX;
    let deltaX = currentX - startX;
    
    // Calculate the movement percentage (0% is open, 100% is hidden)
    let translatePx = open ? Math.max(0, deltaX) : Math.max(-panelWidth, Math.min(0, deltaX));
    let percent = open ? (translatePx / panelWidth) * 100 : 100 + (translatePx / panelWidth) * 100;
    
    panel.style.transform = `translate3d(${percent}%, 0, 0)`;
  });

  // 3. Let go of the handle
  function endDrag(e) {
    if (!isDragging) return;
    isDragging = false;
    if (e.pointerId != null && tab.hasPointerCapture?.(e.pointerId)) {
      tab.releasePointerCapture(e.pointerId);
    }

    panel.classList.remove('is-dragging');
    tab.classList.remove('is-grabbed');
    panel.style.transform = ''; // Clear inline style so CSS takes over
    
    let deltaX = currentX - startX;
    let isTap = Math.abs(deltaX) < 5 && (Date.now() - dragStartedAt < 300);

    // If it was just a quick tap without movement, toggle it
    if (isTap) {
      setOpen(!open);
    } else {
      // Snap logic: did they drag it more than 50% of the way?
      if (open && deltaX > panelWidth * 0.5) {
        setOpen(false); // Snapped closed
      } else if (!open && deltaX < -panelWidth * 0.5) {
        setOpen(true);  // Snapped open
      } else {
        setOpen(open);  // Didn't cross threshold, revert to current state
      }
    }
  }

  tab.addEventListener('pointerup', endDrag);
  tab.addEventListener('pointercancel', endDrag);

  // 4. Double-click fallback for laptop users
  tab.addEventListener('dblclick', (e) => {
    if (docked) return;
    e.preventDefault(); 
    setOpen(!open);
  });

  /* --- the app itself --- */

  const services = mountServicesApp(panel, {
    onRequestClose: () => setOpen(false),
  });

  /* --- docked vs sliding --- */

  const dockQuery = window.matchMedia('(min-width: 1120px)');
  let docked = false;

  function applyDock(isDocked) {
    docked = isDocked;

    panel.classList.toggle('is-docked', docked);
    tab.classList.toggle('is-docked', docked);
    divider.style.display = docked ? '' : 'none';
    panel.setAttribute('aria-hidden', docked ? 'false' : String(!open));

    if (docked) {
      panel.style.transform = '';
      panel.classList.remove('is-dragging', 'is-animating');
    }
  }

  applyDock(dockQuery.matches);
  dockQuery.addEventListener('change', (e) => applyDock(e.matches));

  function setOpen(next) {
    if (docked) return;                 // already permanently visible
    open = next;
    panel.classList.add('is-animating');
    panel.classList.remove('is-dragging');
    panel.style.transform = '';
    panel.classList.toggle('is-open', open);
    panel.setAttribute('aria-hidden', String(!open));
    tab.classList.toggle('is-open', open);
    tab.setAttribute('aria-expanded', String(open));
    tab.setAttribute('aria-label', open ? 'Back to marketplace' : 'Open student tools');

    /* The handle is a door, and the sign on a door names the room it leads to.
       Leaving it reading "Tools" while the tools are already open told the user
       where they were, which they could see, instead of where it would take
       them, which they could not. */
    if (label) label.textContent = open ? 'Feed' : 'Tools';

    toolsBtn?.setAttribute('aria-expanded', String(open));
  }

  /* --- no resize handle ---------------------------------------------------
     Pane sizing is fixed by design. Free dragging let the video pane stretch to
     arbitrary widths, which distorted the phone proportions the whole layout
     depends on. The divider element stays as a seam for the mobile case and is
     hidden entirely once docked. */

  /* The axis-locked swipe that used to live here is gone. It shared its
     direction with nothing, but it shared its *surface* with tap-to-open, and a
     horizontal drag starting on a card was ambiguous. The edge tab replaces it. */

  /* --- header button: the way in without touch --- */

  const toolsBtn = document.querySelector('[data-tools]');
  toolsBtn?.addEventListener('click', () => setOpen(!open));

  /* --- escape steps back through the app before closing the panel --- */

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (services.handleEscape()) return;
    if (open) setOpen(false);
  });

  return {
    open: () => setOpen(true),
    close: () => setOpen(false),
    isOpen: () => open,
    isDocked: () => docked,
    router: services.router,
  };
}
