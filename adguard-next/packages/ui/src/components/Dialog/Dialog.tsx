import { createEffect, onCleanup, onMount, type JSX } from 'solid-js';
import { IconButton } from '../IconButton/IconButton';
import { originFromTrigger } from '../../motion/originFromTrigger';
import './Dialog.css';

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: JSX.Element;
  /** 'md' (default, 560px) for a simple form or confirmation. 'lg' (820px)
   * for content with its own two-pane layout, like Settings. */
  size?: 'md' | 'lg';
  /** Ukuran tetap (px): tinggi dan lebar tidak berubah mengikuti isi. Isi yang lebih panjang scroll di dalam. */
  fixed?: { width: number; height: number };
};

const OPEN_ANIM = 'dialog-grow-in';
const CLOSE_ANIM = 'dialog-shrink-out';

// Reference-counted, so two dialogs open at once (or one opened from inside
// another) don't have the second one's close re-enable scrolling too early.
let scrollLockCount = 0;
let savedBodyOverflow = '';

const lockPageScroll = () => {
  if (scrollLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  scrollLockCount++;
};

const unlockPageScroll = () => {
  scrollLockCount = Math.max(0, scrollLockCount - 1);
  if (scrollLockCount === 0) {
    document.body.style.overflow = savedBodyOverflow;
  }
};

/**
 * A Material-style modal dialog built on the native <dialog> element: focus
 * trapping, backdrop click, and Esc all come from the platform, no dialog
 * library needed.
 *
 * It opens and closes with a grow/shrink animation centered on whatever
 * triggered it (the button the person clicked), using [originFromTrigger] —
 * the same small piece of math any other popover or menu can reuse. Esc, the
 * backdrop, and the close button all go through the same animated path, by
 * intercepting the dialog's native "cancel" event rather than letting it
 * close instantly.
 */
export const Dialog = (props: Props) => {
  let ref: HTMLDialogElement | undefined;
  let trigger: HTMLElement | null = null;
  let closing = false;
  let locked = false;

  const playOpen = () => {
    if (!ref) return;

    // The dialog must already have its final box (showModal has run) before
    // its rect means anything, so this runs on the next frame.
    requestAnimationFrame(() => {
      if (!ref) return;

      if (trigger) {
        const origin = originFromTrigger(ref.getBoundingClientRect(), trigger.getBoundingClientRect());
        ref.style.setProperty('--origin-x', `${origin.x}px`);
        ref.style.setProperty('--origin-y', `${origin.y}px`);
      } else {
        ref.style.removeProperty('--origin-x');
        ref.style.removeProperty('--origin-y');
      }

      ref.classList.remove(CLOSE_ANIM);
      ref.classList.add(OPEN_ANIM);
    });
  };

  // Every way of closing (Esc, backdrop, the X button, or the caller setting
  // `open` to false) funnels through here, so every one gets the same
  // animated close before the dialog actually closes.
  const requestClose = () => {
    if (!ref || closing || !ref.open) return;

    // With animations off, "animationend" never fires: close right away
    // instead of waiting on an event that will never come.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      ref.close();

      return;
    }

    closing = true;
    ref.classList.remove(OPEN_ANIM);
    ref.classList.add(CLOSE_ANIM);

    const onEnd = () => {
      if (!closing) return;
      ref?.removeEventListener('animationend', onEnd);
      closing = false;
      ref?.close();
    };
    ref.addEventListener('animationend', onEnd, { once: true });
    // Tab di latar belakang tidak menjalankan animasi; tanpa ini dialog tidak pernah menutup.
    setTimeout(onEnd, 400);
  };

  createEffect(() => {
    if (!ref) return;

    if (props.open && !ref.open) {
      trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      ref.showModal();
      playOpen();
      locked = true;
      lockPageScroll();
    } else if (!props.open && ref.open) {
      requestClose();
    }
  });

  onMount(() => {
    if (!ref) return;

    // Esc fires "cancel" first; stopping it keeps the dialog open just long
    // enough to play the same closing animation as every other close path.
    const onCancel = (e: Event) => {
      e.preventDefault();
      requestClose();
    };
    // The native "close" event is the final signal, after our animation (or
    // immediately, if something closed the dialog without going through
    // requestClose). Either way, this is what tells the parent to update, and
    // it is the one place every close path passes through exactly once, so
    // the scroll lock is released here rather than in each close path.
    const onNativeClose = () => {
      if (locked) {
        locked = false;
        unlockPageScroll();
      }
      props.onClose();
    };

    ref.addEventListener('cancel', onCancel);
    ref.addEventListener('close', onNativeClose);
    onCleanup(() => {
      ref?.removeEventListener('cancel', onCancel);
      ref?.removeEventListener('close', onNativeClose);
      // Defensive: if this instance unmounts while it still holds the lock
      // (it never closed normally), don't leave scrolling disabled forever.
      if (locked) {
        locked = false;
        unlockPageScroll();
      }
    });
  });

  const onBackdropClick = (e: MouseEvent) => {
    if (e.target === ref) requestClose();
  };

  return (
    <dialog
      ref={ref}
      class="ui-dialog"
      classList={{ 'ui-dialog--lg': props.size === 'lg', 'ui-dialog--fixed': !!props.fixed }}
      style={props.fixed ? { '--dlg-w': `${props.fixed.width}px`, '--dlg-h': `${props.fixed.height}px` } : undefined}
      onClick={onBackdropClick}
      aria-label={props.title}
    >
      <div class="ui-dialog__panel">
        <div class="ui-dialog__header">
          <h2 class="ui-dialog__title">{props.title}</h2>
          <IconButton icon="close" label="Close" onClick={requestClose} />
        </div>
        <div class="ui-dialog__body">{props.children}</div>
      </div>
    </dialog>
  );
};
