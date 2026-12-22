import { useEffect } from 'react';

// One accessible behavior for every main popup:
// - Escape closes the topmost overlay; clicking the backdrop (the dimmed
//   area itself, not the sheet) closes it too. Closing reuses each
//   popup's own Batal/Tutup button, so cleanup logic stays per popup.
// - Every dimmed overlay becomes a proper dialog for assistive tech:
//   role="dialog", aria-modal="true", and an aria-label taken from its
//   first heading when the popup did not provide one.
// - Focus moves into the dialog when it opens (unless the popup already
//   autofocused a field), Tab/Shift+Tab stay trapped inside the topmost
//   dialog, and focus returns to the element that opened it on close.
// - Background scrolling is locked while any dialog is open.
// Overlays that must not behave this way can opt out entirely with
// data-no-modal-dismiss. Full-screen editors without a dimmed backdrop
// are intentionally left alone.
const OVERLAY_SELECTOR = 'div.fixed.inset-0:not([data-no-modal-dismiss])';
const CLOSE_TEXTS = new Set(['batal', 'tutup', 'cancel', 'close']);
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function isDialogOverlay(overlay: Element): boolean {
  if (overlay.getAttribute('role') === 'dialog') return true;
  if (overlay.querySelector('[role="dialog"]')) return true;
  const cls = overlay.className || '';
  return /bg-(slate|stone|gray|zinc|neutral)-9\d\d\/|bg-black\/|backdrop-blur/.test(cls);
}

function dialogRoot(overlay: Element): Element {
  if (overlay.getAttribute('role') === 'dialog') return overlay;
  return overlay.querySelector('[role="dialog"]') || overlay;
}

function isEnabled(button: HTMLButtonElement | null): button is HTMLButtonElement {
  return !!button && !button.disabled && button.getAttribute('aria-disabled') !== 'true';
}

function findCloseButton(overlay: Element): HTMLButtonElement | null {
  const marked = overlay.querySelector<HTMLButtonElement>('[data-modal-close]');
  if (isEnabled(marked)) return marked;
  const labelled = overlay.querySelector<HTMLButtonElement>(
    'button[aria-label="Tutup"], button[aria-label="Close"]'
  );
  if (isEnabled(labelled)) return labelled;
  const buttons = Array.from(overlay.querySelectorAll<HTMLButtonElement>('button'));
  return (
    buttons.find(
      (button) =>
        isEnabled(button) && CLOSE_TEXTS.has((button.textContent || '').trim().toLowerCase())
    ) || null
  );
}

function visibleOverlays(): Element[] {
  return Array.from(document.querySelectorAll(OVERLAY_SELECTOR)).filter((el) => {
    if (!isDialogOverlay(el)) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
}

function topmostOverlay(): Element | null {
  const overlays = visibleOverlays();
  return overlays.length ? overlays[overlays.length - 1] : null;
}

function focusableIn(root: Element): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && el.offsetParent !== null;
  });
}

function decorate(overlay: Element): void {
  const root = dialogRoot(overlay);
  if (root.getAttribute('role') !== 'dialog') root.setAttribute('role', 'dialog');
  if (!root.hasAttribute('aria-modal')) root.setAttribute('aria-modal', 'true');
  if (!root.hasAttribute('aria-label') && !root.hasAttribute('aria-labelledby')) {
    const heading = root.querySelector('h1, h2, h3, [role="heading"]');
    const label = (heading?.textContent || '').trim().replace(/\s+/g, ' ');
    if (label) root.setAttribute('aria-label', label.slice(0, 120));
  }
}

export const ModalBehavior: React.FC = () => {
  useEffect(() => {
    // overlay element -> element focused before it opened
    const openStack = new Map<Element, Element | null>();
    let savedBodyOverflow: string | null = null;

    const syncScrollLock = () => {
      if (openStack.size > 0 && savedBodyOverflow === null) {
        savedBodyOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
      } else if (openStack.size === 0 && savedBodyOverflow !== null) {
        document.body.style.overflow = savedBodyOverflow;
        savedBodyOverflow = null;
      }
    };

    const focusInto = (overlay: Element) => {
      const root = dialogRoot(overlay);
      const active = document.activeElement;
      if (active && active !== document.body && root.contains(active)) return;
      const preferred =
        root.querySelector<HTMLElement>('[data-modal-autofocus]') ||
        root.querySelector<HTMLElement>('input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled])') ||
        findCloseButton(overlay) ||
        focusableIn(root)[0];
      if (preferred) {
        preferred.focus({ preventScroll: true });
        return;
      }
      const panel = (root.firstElementChild as HTMLElement | null) || (root as HTMLElement);
      if (!panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1');
      panel.focus({ preventScroll: true });
    };

    const scan = () => {
      const overlays = visibleOverlays();
      for (const overlay of overlays) {
        decorate(overlay);
        if (!openStack.has(overlay)) {
          openStack.set(overlay, document.activeElement);
          // Only the topmost dialog grabs focus; lower ones keep theirs.
          if (overlay === overlays[overlays.length - 1]) {
            requestAnimationFrame(() => focusInto(overlay));
          }
        }
      }
      for (const [overlay, restoreTo] of Array.from(openStack.entries())) {
        if (!overlays.includes(overlay)) {
          openStack.delete(overlay);
          const active = document.activeElement;
          const focusLost = !active || active === document.body || overlay.contains(active);
          if (focusLost && restoreTo instanceof HTMLElement && document.contains(restoreTo)) {
            restoreTo.focus({ preventScroll: true });
          }
        }
      }
      syncScrollLock();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const overlay = topmostOverlay();
      if (!overlay) return;
      if (event.key === 'Escape') {
        const close = findCloseButton(overlay);
        if (close) {
          event.preventDefault();
          close.click();
        }
        return;
      }
      if (event.key !== 'Tab') return;
      const root = dialogRoot(overlay);
      const items = focusableIn(root);
      if (!items.length) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!active || !root.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus({ preventScroll: true });
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };

    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (!target || !target.matches?.(OVERLAY_SELECTOR)) return;
      if (!isDialogOverlay(target)) return;
      const close = findCloseButton(target);
      if (close) close.click();
    };

    const observer = new MutationObserver(scan);
    observer.observe(document.body, { childList: true, subtree: true });
    scan();

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('click', onClick, true);
    return () => {
      observer.disconnect();
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('click', onClick, true);
      if (savedBodyOverflow !== null) {
        document.body.style.overflow = savedBodyOverflow;
        savedBodyOverflow = null;
      }
    };
  }, []);

  return null;
};
