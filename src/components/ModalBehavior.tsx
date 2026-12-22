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
// - A fixed full-screen page (for example the admin focus editor) is not
//   a modal merely because it covers the viewport: real popups either
//   expose dialog semantics or sit on a dimmed, translucent backdrop.
//   Stacking follows computed z-index before DOM order, a backdrop
//   click only dismisses when the press started and ended on that same
//   backdrop, and held/IME Escape presses do not close popups.
// Overlays that must not behave this way can opt out entirely with
// data-no-modal-dismiss. Full-screen editors without a dimmed backdrop
// are intentionally left alone.
const OVERLAY_SELECTOR = 'div.fixed.inset-0:not([data-no-modal-dismiss])';
const CLOSE_TEXTS = new Set(['batal', 'batalkan', 'tutup', 'cancel', 'close']);
const CLOSE_LABEL = /^(?:tutup|close)(?:\s+(?:modal|dialog|popup|panduan|guide))?$/;
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function normalizeLabel(value: string | null | undefined): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.。]+$/, '');
}

function isCloseLabel(value: string | null | undefined): boolean {
  const label = normalizeLabel(value);
  return CLOSE_TEXTS.has(label) || CLOSE_LABEL.test(label);
}

function isVisible(element: Element): boolean {
  if (element.closest('[hidden], [aria-hidden="true"], [inert]')) return false;

  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;

  let opacity = 1;
  let current: Element | null = element;
  while (current && current !== document.documentElement) {
    const style = window.getComputedStyle(current);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const parsedOpacity = Number.parseFloat(style.opacity);
    if (Number.isFinite(parsedOpacity)) opacity *= parsedOpacity;
    if (opacity <= 0) return false;
    current = current.parentElement;
  }
  return true;
}

function hasTranslucentBackground(overlay: Element): boolean {
  const background = window.getComputedStyle(overlay).backgroundColor;
  const rgba = background.match(
    /^rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)$/i
  );
  if (rgba) {
    const alpha = Number.parseFloat(rgba[1]);
    return alpha > 0 && alpha < 1;
  }

  // Modern browsers can serialize translucent colors as rgb(... / alpha).
  const modern = background.match(/\/\s*([\d.]+)(%?)\s*\)$/);
  if (!modern) return false;
  const alpha = Number.parseFloat(modern[1]) / (modern[2] === '%' ? 100 : 1);
  return alpha > 0 && alpha < 1;
}

function isDialogOverlay(overlay: Element): boolean {
  if (!isVisible(overlay)) return false;

  // A fixed full-screen page (for example the admin focus editor) is not
  // a modal merely because it covers the viewport. Treating it as one
  // made Escape/backdrop clicks press the first Batal button inside the
  // page. Real popups either expose dialog semantics or sit on a dimmed,
  // translucent backdrop (directly or through a backdrop child).
  if (
    overlay.matches('[role="dialog"], [role="alertdialog"], [aria-modal="true"]') ||
    overlay.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')
  ) {
    return true;
  }
  if (hasTranslucentBackground(overlay)) return true;

  if (
    Array.from(overlay.children).some(
      (child) =>
        child.matches('.absolute.inset-0') &&
        isVisible(child) &&
        hasTranslucentBackground(child)
    )
  ) {
    return true;
  }
  // Backdrop utility classes whose computed color may not serialize as
  // translucent in every browser (kept from the previous behavior).
  const cls = typeof overlay.className === 'string' ? overlay.className : '';
  return /bg-(slate|stone|gray|zinc|neutral)-9\d\d\/|bg-black\/|backdrop-blur/.test(cls);
}

function dialogRoot(overlay: Element): Element {
  if (overlay.getAttribute('role') === 'dialog') return overlay;
  return overlay.querySelector('[role="dialog"]') || overlay;
}

function isEnabled(button: HTMLButtonElement | null): button is HTMLButtonElement {
  return (
    !!button &&
    !button.disabled &&
    button.getAttribute('aria-disabled') !== 'true' &&
    isVisible(button)
  );
}

function findCloseButton(overlay: Element): HTMLButtonElement | null {
  const marked = Array.from(
    overlay.querySelectorAll<HTMLButtonElement>('button[data-modal-close]')
  ).find(isEnabled);
  if (marked) return marked;

  const buttons = Array.from(overlay.querySelectorAll<HTMLButtonElement>('button')).filter(
    isEnabled
  );
  return (
    buttons.find((button) => isCloseLabel(button.getAttribute('aria-label'))) ||
    buttons.find((button) => isCloseLabel(button.textContent)) ||
    null
  );
}

function visibleOverlays(): Element[] {
  return Array.from(document.querySelectorAll(OVERLAY_SELECTOR)).filter(isDialogOverlay);
}

function pickTopmost(overlays: Element[]): Element | null {
  if (!overlays.length) return null;
  // DOM order alone is not stacking order: a confirmation at z-60 or a
  // feedback dialog at z-110 must win over a later z-50 sheet. Equal
  // z-indexes keep the existing last-in-DOM behavior.
  return (
    overlays
      .map((overlay, domIndex) => {
        const zIndex = Number.parseInt(window.getComputedStyle(overlay).zIndex, 10);
        return { overlay, domIndex, zIndex: Number.isFinite(zIndex) ? zIndex : 0 };
      })
      .sort((a, b) => a.zIndex - b.zIndex || a.domIndex - b.domIndex)
      .at(-1)?.overlay ?? null
  );
}

function topmostOverlay(): Element | null {
  return pickTopmost(visibleOverlays());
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

interface BackdropPress {
  overlay: Element;
  pointerId: number;
  x: number;
  y: number;
  startedAt: number;
}

export const ModalBehavior: React.FC = () => {
  useEffect(() => {
    // overlay element -> element focused before it opened
    const openStack = new Map<Element, Element | null>();
    let savedBodyOverflow: string | null = null;
    let backdropPress: BackdropPress | null = null;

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
      const topmost = pickTopmost(overlays);
      for (const overlay of overlays) {
        decorate(overlay);
        if (!openStack.has(overlay)) {
          openStack.set(overlay, document.activeElement);
          // Only the topmost dialog grabs focus; lower ones keep theirs.
          if (overlay === topmost) {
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
        // Held Escape or IME composition must not close popups; one
        // press closes only the topmost popup.
        if (event.repeat || event.isComposing || event.keyCode === 229) return;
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

    const onPointerDown = (event: PointerEvent) => {
      backdropPress = null;
      if (!event.isPrimary || event.button !== 0) return;
      const target = event.target as Element | null;
      if (!target?.matches?.(OVERLAY_SELECTOR) || !isDialogOverlay(target)) return;
      backdropPress = {
        overlay: target,
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        startedAt: event.timeStamp,
      };
    };

    const clearBackdropPress = (event: PointerEvent) => {
      if (backdropPress?.pointerId === event.pointerId) backdropPress = null;
    };

    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (!target?.matches?.(OVERLAY_SELECTOR) || !isDialogOverlay(target)) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

      // A drag that starts inside the sheet (selecting text, scrolling,
      // or using a slider) can end over the backdrop and synthesize a
      // click whose target is the overlay. Only dismiss for a press
      // that both started and ended on that same backdrop. detail === 0
      // is a keyboard/assistive-technology click without a pointer drag.
      const press = backdropPress;
      backdropPress = null;
      if (event.detail !== 0) {
        if (!press || press.overlay !== target) return;
        const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
        if (moved > 12 || event.timeStamp - press.startedAt > 1000) return;
      }

      const close = findCloseButton(target);
      if (close) close.click();
    };

    const observer = new MutationObserver(scan);
    observer.observe(document.body, { childList: true, subtree: true });
    scan();

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointercancel', clearBackdropPress, true);
    document.addEventListener('click', onClick, true);
    return () => {
      observer.disconnect();
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointercancel', clearBackdropPress, true);
      document.removeEventListener('click', onClick, true);
      if (savedBodyOverflow !== null) {
        document.body.style.overflow = savedBodyOverflow;
        savedBodyOverflow = null;
      }
    };
  }, []);

  return null;
};
