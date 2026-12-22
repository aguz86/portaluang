import { useEffect } from 'react';

// One dismiss behavior for every main popup: Escape closes the topmost
// overlay and clicking the backdrop (the dimmed area itself, not the
// sheet) closes it too. Closing reuses each popup's own Batal/Tutup
// button, so every popup keeps its own cleanup logic. Overlays that
// must not be dismissed this way can opt out with data-no-modal-dismiss.
const OVERLAY_SELECTOR = 'div.fixed.inset-0:not([data-no-modal-dismiss])';
const CLOSE_TEXTS = new Set(['batal', 'tutup', 'cancel', 'close']);

function findCloseButton(overlay: Element): HTMLButtonElement | null {
  const marked = overlay.querySelector<HTMLButtonElement>('[data-modal-close]');
  if (marked) return marked;
  const labelled = overlay.querySelector<HTMLButtonElement>(
    'button[aria-label="Tutup"], button[aria-label="Close"]'
  );
  if (labelled) return labelled;
  const buttons = Array.from(overlay.querySelectorAll<HTMLButtonElement>('button'));
  return (
    buttons.find((button) => CLOSE_TEXTS.has((button.textContent || '').trim().toLowerCase())) ||
    null
  );
}

function topmostOverlay(): Element | null {
  const overlays = Array.from(document.querySelectorAll(OVERLAY_SELECTOR)).filter((el) => {
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
  return overlays.length ? overlays[overlays.length - 1] : null;
}

export const ModalBehavior: React.FC = () => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const overlay = topmostOverlay();
      if (!overlay) return;
      const close = findCloseButton(overlay);
      if (close) {
        event.preventDefault();
        close.click();
      }
    };

    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (!target || !target.matches?.(OVERLAY_SELECTOR)) return;
      const close = findCloseButton(target);
      if (close) close.click();
    };

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('click', onClick, true);
    };
  }, []);

  return null;
};
