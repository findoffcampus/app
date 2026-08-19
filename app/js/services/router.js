/**
 * Router for the services app.
 *
 * The services side is its own application, so it gets its own navigation stack
 * rather than borrowing the marketplace's. It is a stack, not a flat switch:
 * views push on top of each other and `back()` pops, which is what makes the
 * header's back button behave the way a native app's does.
 *
 * Deliberately not URL-based. The services app lives inside a panel on mobile
 * and a docked pane on desktop, alongside the feed — putting its state in the
 * address bar would fight the marketplace for the same URL.
 */

export function createRouter({ mount, views, initial }) {
  const stack = [];
  let disposeCurrent = null;

  function render() {
    const entry = stack[stack.length - 1];
    if (!entry) return;

    const view = views[entry.name];
    if (!view) throw new Error(`Unknown view: ${entry.name}`);

    // Let the outgoing view release timers, observers and listeners.
    disposeCurrent?.();
    disposeCurrent = null;

    mount.innerHTML = '';
    mount.scrollTop = 0;

    const result = view({ ...entry.props, router: api });

    if (result instanceof Node) {
      mount.appendChild(result);
    } else if (result && typeof result === 'object') {
      if (result.el) mount.appendChild(result.el);
      if (typeof result.dispose === 'function') disposeCurrent = result.dispose;
    }
  }

  const api = {
    /** Replace the whole stack — used for tab-level navigation. */
    go(name, props = {}) {
      stack.length = 0;
      stack.push({ name, props });
      render();
    },

    /** Push a view on top, keeping what is underneath for back(). */
    push(name, props = {}) {
      stack.push({ name, props });
      render();
    },

    back() {
      if (stack.length <= 1) return false;
      stack.pop();
      render();
      return true;
    },

    get canGoBack() { return stack.length > 1; },
    get current() { return stack[stack.length - 1]?.name ?? null; },
  };

  if (initial) api.go(initial);

  return api;
}
