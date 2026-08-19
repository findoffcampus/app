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

  tab.addEventListener('click', () => setOpen(!open));

  let open = false;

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
