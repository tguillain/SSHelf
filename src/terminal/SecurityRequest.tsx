import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { layers } from '../ui/layerDom';
import { Overlay } from '../ui/Overlay';

type SecurityRequestProps = {
  isHidden: boolean;
  /** Escape, for the requests that can be cancelled with it. */
  onCancel?: () => void;
  children: ReactNode;
};

// A session's question stays in its pane, unless it arrives while a sheet or a menu is open:
// it then comes to the front of the window.
export const SecurityRequest = ({ isHidden, onCancel, children }: SecurityRequestProps) => {
  const [app] = useState(() => (layers.hasOverlay() ? document.querySelector('.app') : null));

  return app ? (
    createPortal(
      <Overlay kind="request" onDismiss={onCancel}>
        {children}
      </Overlay>,
      app,
    )
  ) : (
    <Overlay kind="inline" isHidden={isHidden} onDismiss={onCancel}>
      {children}
    </Overlay>
  );
};
