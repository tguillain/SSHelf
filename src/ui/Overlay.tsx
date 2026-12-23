import {
  createContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import { isDeliberate, type Press } from './answerGate';
import { createDelay, currentFocus, isTextField, layers, mountLayer } from './layerDom';
import type { Layer } from './layers';

/** True while a security request does not listen to answers yet. */
export const DelayedRequestContext = createContext(false);

type OverlayProps = {
  /** `request` is a modal security request, `inline` one shown inside its pane. */
  kind?: 'sheet' | 'request' | 'inline';
  /** Lets a shortcut bring this sheet back to the front. */
  name?: string;
  className?: string;
  /** Escape, wherever the focus is. */
  onDismiss?: () => void;
  dismissOnBackdrop?: boolean;
  /** An inline request on a tab that is not shown: its delay starts again when it is. */
  isHidden?: boolean;
  children: ReactNode;
};

const ANSWER_KEYS = ['Enter', ' ', 'Escape'];

export const Overlay = ({
  kind = 'sheet',
  name,
  className,
  onDismiss,
  dismissOnBackdrop = false,
  isHidden = false,
  children,
}: OverlayProps) => {
  const ref = useRef<HTMLDivElement>(null);
  const layerRef = useRef<Layer | null>(null);
  const pressRef = useRef<Press | null>(null);
  /** A pointerdown was seen, and not yet the mousedown that goes with it. */
  const isMouseDownDue = useRef(false);
  const wasHidden = useRef(isHidden);
  const [origin] = useState(currentFocus);
  const isRequest = kind !== 'sheet';
  const [isDelayed, setDelayed] = useState(isRequest);
  const [delay] = useState(() => createDelay(() => ref.current, () => layerRef.current, origin, setDelayed));
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  useLayoutEffect(() => {
    if (!ref.current) {
      return;
    }
    const dismiss = dismissRef.current ? () => dismissRef.current?.() : undefined;
    const { layer, unmount } = mountLayer({ kind, name, dismiss, onArm: isRequest ? delay.start : undefined }, ref.current, origin);
    layerRef.current = layer;
    return () => {
      delay.dispose();
      unmount();
    };
  }, [kind, name, origin, isRequest, delay]);

  useEffect(() => {
    if (wasHidden.current && !isHidden && isRequest && layerRef.current) {
      layers.rearm(layerRef.current);
    }
    wasHidden.current = isHidden;
  }, [isHidden, isRequest]);

  useEffect(() => {
    if (!isRequest) {
      return;
    }
    // Once a key is up, and the click it may cause is over, it says nothing about the next click.
    const forgetKey = () => {
      const press = pressRef.current;
      window.setTimeout(() => {
        if (press?.kind === 'key' && pressRef.current === press) {
          pressRef.current = null;
        }
      });
    };
    window.addEventListener('keyup', forgetKey, true);
    return () => window.removeEventListener('keyup', forgetKey, true);
  }, [isRequest]);

  // Read when a press starts: that is what makes it an answer or not.
  const isAcceptedNow = () => !layerRef.current || !layers.isGuarded(layerRef.current);

  const refuse = (event: SyntheticEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };

  const rememberPointer = (event: MouseEvent) => {
    const button = (event.target as Element).closest('button');
    pressRef.current = { kind: 'pointer', target: button, isAccepted: isAcceptedNow() };
  };

  const handlePointerDown = (event: MouseEvent) => {
    isMouseDownDue.current = true;
    rememberPointer(event);
  };

  // A press during the delay would focus the button under it. A field may be chosen at any time.
  const handleMouseDown = (event: MouseEvent) => {
    // After a release that never came, WebKit sends the next press as a mousedown alone.
    if (!isMouseDownDue.current && event.button === 0) {
      rememberPointer(event);
    }
    isMouseDownDue.current = false;
    if (!isAcceptedNow() && !(event.target instanceof HTMLElement && isTextField(event.target))) {
      refuse(event);
    }
  };

  const handleClick = (event: MouseEvent) => {
    const button = (event.target as Element).closest('button');
    const press = pressRef.current;
    pressRef.current = null;
    const isAllowed = button
      ? isDeliberate(
          press,
          {
            isPointer: event.detail > 0,
            button,
            isActivatedFrom: (target) =>
              target === button || (target instanceof HTMLInputElement && target.form !== null && target.form === button.form),
          },
          isAcceptedNow(),
        )
      : isAcceptedNow();
    if (!isAllowed) {
      refuse(event);
    }
  };

  const handleKeyDownCapture = (event: KeyboardEvent) => {
    const isOnField = event.target instanceof HTMLInputElement && event.key === ' ';
    if (!ANSWER_KEYS.includes(event.key) || isOnField) {
      return;
    }
    if (event.repeat) {
      refuse(event);
      return;
    }
    const isAccepted = isAcceptedNow();
    // A refused Enter ends here. Space clicks on its release, so it is remembered until then.
    pressRef.current = !isAccepted && event.key === 'Enter' ? null : { kind: 'key', target: event.target, isAccepted };
    if (!isAccepted) {
      refuse(event);
    }
  };

  const handleEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && onDismiss) {
      refuse(event);
      onDismiss();
    }
  };

  const base = kind === 'inline' ? 'pane__overlay' : 'overlay';

  return (
    <DelayedRequestContext value={isRequest && isDelayed}>
      <div
        className={className ? `${base} ${className}` : base}
        ref={ref}
        tabIndex={isRequest ? -1 : undefined}
        data-delayed={(isRequest && isDelayed) || undefined}
        {...(isRequest && {
          onPointerDownCapture: handlePointerDown,
          onMouseDownCapture: handleMouseDown,
          onClickCapture: handleClick,
          onSubmitCapture: (event: SyntheticEvent) => !isAcceptedNow() && refuse(event),
          onKeyDownCapture: handleKeyDownCapture,
          onKeyDown: handleEscape,
        })}
        onMouseDown={(event) => dismissOnBackdrop && event.target === event.currentTarget && onDismiss?.()}
      >
        {children}
      </div>
    </DelayedRequestContext>
  );
};
