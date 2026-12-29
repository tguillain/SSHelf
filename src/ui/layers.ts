/** How long the answers to a security request are ignored when it turns up over something else. */
export const GUARD_MS = 700;

/**
 * `sheet`: a modal opened by the user. `request`: a modal security request. `inline`: a security
 * request shown inside its pane. `menu`: a context menu, which a request closes.
 */
export type LayerKind = 'sheet' | 'request' | 'inline' | 'menu';

export type LayerSpec = {
  kind: LayerKind;
  name?: string;
  dismiss?: () => void;
  /** A delay starts: `wasBusy` if a sheet or a menu was over the request, or is under it. */
  onArm?: (wasBusy: boolean) => void;
};

export type Layer = LayerSpec & { isCovered: boolean; isUnderSheet: boolean; guardUntil: number };

const isRequest = (layer: Layer) => layer.kind === 'request' || layer.kind === 'inline';
const isModal = (layer: Layer) => layer.kind === 'sheet' || layer.kind === 'request';

// The single order that decides what is drawn on top, what is inert, and who gets focus and keys.
export const createLayers = (now: () => number) => {
  let stack: Layer[] = [];

  const modals = () => stack.filter(isModal);
  const top = (): Layer | null => modals()[modals().length - 1] ?? null;
  const arm = (layer: Layer, wasBusy: boolean) => {
    layer.guardUntil = now() + GUARD_MS;
    layer.onArm?.(wasBusy);
  };

  // A request that shows up again after being covered is armed anew.
  const expose = () => {
    const front = top();
    stack.filter(isRequest).forEach((layer) => {
      if (front && layer !== front) {
        layer.isCovered = true;
        layer.isUnderSheet ||= front.kind === 'sheet';
      } else if (layer.isCovered) {
        layer.isCovered = false;
        arm(layer, layer.isUnderSheet);
        layer.isUnderSheet = false;
      }
    });
  };

  return {
    modals,
    top,
    isBusy: () => stack.length > 0,
    hasOverlay: () => stack.some((layer) => layer.kind !== 'inline'),
    isGuarded: (layer: Layer) => now() < layer.guardUntil,
    add: (spec: LayerSpec): Layer => {
      const layer: Layer = { ...spec, isCovered: false, isUnderSheet: false, guardUntil: 0 };
      if (!isRequest(layer)) {
        stack = [...stack, layer];
        expose();
        return layer;
      }
      // Every request starts with a delay: the last key or click was not meant for it.
      arm(layer, stack.some((other) => other.kind === 'sheet' || other.kind === 'menu'));
      stack.filter((other) => other.kind === 'menu').forEach((menu) => menu.dismiss?.());
      if (layer.kind === 'request') {
        // In front of the user's sheets, but behind the requests that came first.
        const waiting = stack.filter((other) => other.kind === 'request');
        stack = [...stack.filter((other) => other.kind !== 'request'), layer, ...waiting];
      } else {
        stack = [...stack, layer];
      }
      expose();
      return layer;
    },
    /** For a request that comes into view again, such as on a tab that was hidden. */
    rearm: (layer: Layer) => arm(layer, false),
    remove: (layer: Layer) => {
      stack = stack.filter((other) => other !== layer);
      expose();
    },
    /** Brings an already open sheet to the front; false if there is nothing to bring. */
    raise: (name: string) => {
      const layer = modals().find((other) => other.name === name);
      if (!layer || layer === top()) {
        return false;
      }
      stack = [...stack.filter((other) => other !== layer), layer];
      expose();
      return true;
    },
  };
};
