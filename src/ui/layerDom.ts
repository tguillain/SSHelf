import { createTyping, mayFocusButton, mayFocusField } from './answerGate';
import { trappedIndex } from './focus';
import { createLayers, GUARD_MS, type Layer, type LayerSpec } from './layers';

export const layers = createLayers(() => performance.now());
const typing = createTyping(() => performance.now());

type Mounted = { node: HTMLElement; origin: HTMLElement | null; last: HTMLElement | null };

const mounted = new Map<Layer, Mounted>();
const BASE_Z_INDEX = 100;
const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

let inerted: HTMLElement[] = [];
let pointed: HTMLElement | null = null;

const activeElement = () =>
  document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;

/** What the user is on. WebKit does not focus a clicked button: the pointer says which one it was. */
export const currentFocus = () => activeElement() ?? (pointed?.isConnected ? pointed : null);

export const focusables = (node: HTMLElement) =>
  [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((element) => element.getClientRects().length > 0);

// One place draws the order: the front sheet is on top, and everything else is inert.
const paint = () => {
  inerted.forEach((element) => (element.inert = false));
  inerted = [];
  const modals = layers.modals();
  modals.forEach((layer, index) => {
    const entry = mounted.get(layer);
    if (entry) {
      entry.node.style.zIndex = String(BASE_Z_INDEX + index);
    }
  });
  const front = layers.top();
  const node = front && mounted.get(front)?.node;
  if (node?.parentElement) {
    inerted = [...node.parentElement.children].filter(
      (element): element is HTMLElement => element !== node && element instanceof HTMLElement && !element.inert,
    );
    inerted.forEach((element) => (element.inert = true));
  }
};

export const isTextField = (element: HTMLElement) =>
  element.isContentEditable ||
  element instanceof HTMLTextAreaElement ||
  element instanceof HTMLSelectElement ||
  (element instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit'].includes(element.type));

/** Whether the focus is in a field outside `node`; the pane's own terminal, not yet open, does not count. */
const isInOtherField = (node: HTMLElement, active = activeElement()) => {
  if (!active || node.contains(active) || !isTextField(active)) {
    return false;
  }
  // Missing before Safari 17.4: the field then counts as visible.
  if (active.checkVisibility?.({ visibilityProperty: true }) === false) {
    return false;
  }
  return !(active.classList.contains('xterm-helper-textarea') && node.closest('.pane')?.contains(active));
};

/** The button or the field a request puts forward. */
const answerTarget = (node: HTMLElement) => node.querySelector<HTMLElement>('[data-answer-focus]');

const isInOtherRequest = (node: HTMLElement) =>
  [...mounted].some(
    ([layer, entry]) =>
      (layer.kind === 'request' || layer.kind === 'inline') && entry.node !== node && entry.node.contains(document.activeElement),
  );

/**
 * Follows the delay of a request: `onChange` says whether it is delayed. Its first field gets the
 * focus at once, its usual button once the delay is over, unless someone was writing.
 */
export const createDelay = (
  node: () => HTMLElement | null,
  layer: () => Layer | null,
  /** Where the focus was when the request was drawn. */
  origin: HTMLElement | null,
  onChange: (isDelayed: boolean) => void,
) => {
  let timer = 0;
  let displayedAt = 0;
  let wasBusy = false;

  const settle = () => {
    const current = layer();
    const element = node();
    if (!current || !element) {
      return;
    }
    const remaining = current.guardUntil - performance.now();
    if (remaining > 0) {
      timer = window.setTimeout(settle, remaining);
      return;
    }
    onChange(false);
    const target = answerTarget(element);
    const isFront = current.kind === 'inline' ? !layers.top() : layers.top() === current;
    if (!target || isTextField(target) || !isFront || isInOtherRequest(element)) {
      return;
    }
    if (mayFocusButton({ wasBusy, isInOtherField: isInOtherField(element), lastKeyAt: typing.lastKeyAt(), displayedAt })) {
      target.focus();
    }
  };

  return {
    dispose: () => {
      window.clearTimeout(timer);
      displayedAt = 0;
    },
    start: (isBusy: boolean) => {
      window.clearTimeout(timer);
      // Read now: a sheet in front takes the focus away from the field before the delay is over.
      const element = node();
      wasBusy = isBusy || (element !== null && (isInOtherField(element) || (displayedAt === 0 && isInOtherField(element, origin))));
      displayedAt = performance.now();
      onChange(true);
      timer = window.setTimeout(settle, GUARD_MS);
      const target = element && answerTarget(element);
      if (target && isTextField(target) && mayFocusField({ wasBusy, isInOtherField: false }) && !isInOtherRequest(element)) {
        target.focus();
      }
    },
  };
};

const isWritingIn = (node: HTMLElement) => {
  const active = activeElement();
  return active !== null && node.contains(active) && isTextField(active);
};

// Focus goes to the front sheet. A request takes it itself, or its field, never one of its buttons.
const focusFront = () => {
  const front = layers.top();
  const entry = front && mounted.get(front);
  if (!front || !entry) {
    return;
  }
  const isInside = entry.node.contains(document.activeElement);
  if (front.kind === 'request' && (layers.isGuarded(front) || !isInside)) {
    if (!isWritingIn(entry.node)) {
      entry.node.focus();
    }
  } else if (!isInside) {
    const target = entry.last?.isConnected ? entry.last : focusables(entry.node)[0];
    (target ?? entry.node).focus();
  }
};

const restore = (origin: HTMLElement | null) => {
  const delayed = [...mounted].find(
    ([layer, entry]) => layer.kind === 'inline' && layers.isGuarded(layer) && origin && entry.node.contains(origin),
  );
  if (delayed) {
    delayed[1].node.focus();
  } else if (!activeElement() && origin?.isConnected) {
    origin.focus();
  }
};

export const mountLayer = (spec: LayerSpec, node: HTMLElement, origin: HTMLElement | null) => {
  const layer = layers.add(spec);
  const last = node.contains(document.activeElement) ? activeElement() : null;
  mounted.set(layer, { node, origin, last });
  paint();
  if (layer.kind === 'request' || layer.kind === 'sheet') {
    focusFront();
  } else if (layer.kind === 'inline' && !isWritingIn(node) && !isInOtherField(node) && !isInOtherRequest(node)) {
    node.focus();
  }

  const unmount = () => {
    const entry = mounted.get(layer);
    layers.remove(layer);
    mounted.delete(layer);
    // Whatever was opened from the closed layer now comes back to where that layer came from.
    mounted.forEach((other) => {
      if (other.origin && node.contains(other.origin)) {
        other.origin = entry?.origin ?? null;
      }
    });
    paint();
    // After the commit, once the layer is gone and anything that replaces it has taken the focus.
    queueMicrotask(() => {
      if (node.isConnected || layer.kind === 'menu') {
        return;
      }
      if (layers.top()) {
        focusFront();
      } else {
        restore(entry?.origin ?? null);
      }
    });
  };

  return { layer, unmount };
};

/** Brings an open sheet in front of the others and gives it the focus. */
export const raiseLayer = (name: string) => {
  if (!layers.raise(name)) {
    return false;
  }
  paint();
  focusFront();
  return true;
};

export const installLayerListeners = () => {
  // Captured on the window, so that nothing can hide a key.
  window.addEventListener('keydown', (event) => typing.keyDown(event.key), true);
  document.addEventListener(
    'pointerdown',
    (event) => {
      pointed = event.target instanceof Element ? event.target.closest<HTMLElement>(FOCUSABLE) : null;
    },
    true,
  );
  document.addEventListener('focusin', (event) => {
    mounted.forEach((entry) => {
      if (event.target instanceof HTMLElement && event.target !== entry.node && entry.node.contains(event.target)) {
        entry.last = event.target;
      }
    });
  });
  // The front layer is read before the sheet's own handlers run: one Escape closes one layer.
  let front: Layer | null = null;
  window.addEventListener('keydown', () => (front = layers.top()), true);
  document.addEventListener('keydown', (event) => {
    if (!front || front !== layers.top() || (event.key !== 'Escape' && event.key !== 'Tab')) {
      return;
    }
    const node = mounted.get(front)?.node;
    if (!node) {
      return;
    }
    if (layers.isGuarded(front)) {
      event.preventDefault();
    } else if (event.key === 'Escape') {
      const isAnswer = front.kind === 'request';
      if (front.dismiss && !(isAnswer && event.repeat)) {
        event.preventDefault();
        front.dismiss();
      }
    } else {
      const items = focusables(node);
      const index = trappedIndex(items.length, items.indexOf(document.activeElement as HTMLElement), event.shiftKey);
      if (index !== null) {
        event.preventDefault();
        items[index].focus();
      }
    }
  });
};
