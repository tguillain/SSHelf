import { describe, expect, it, vi } from 'vitest';
import { createLayers, GUARD_MS } from './layers';

const setup = () => {
  const clock = { time: 1000 };
  return { clock, layers: createLayers(() => clock.time) };
};

describe('order', () => {
  it('draws the latest sheet in front and brings an open one back', () => {
    const { layers } = setup();
    const settings = layers.add({ kind: 'sheet', name: 'settings' });
    const palette = layers.add({ kind: 'sheet', name: 'palette' });
    expect(layers.modals()).toEqual([settings, palette]);
    expect(layers.raise('settings')).toBe(true);
    expect(layers.top()).toBe(settings);
    expect(layers.raise('settings')).toBe(false);
    expect(layers.raise('absent')).toBe(false);
  });

  it('sends Escape and Tab to the front sheet only', () => {
    const { layers } = setup();
    const edit = { kind: 'sheet' as const, dismiss: vi.fn() };
    const palette = { kind: 'sheet' as const, dismiss: vi.fn() };
    layers.add(edit);
    const front = layers.add(palette);
    layers.top()?.dismiss?.();
    expect(palette.dismiss).toHaveBeenCalledOnce();
    expect(edit.dismiss).not.toHaveBeenCalled();
    layers.remove(front);
    expect(layers.top()?.dismiss).toBe(edit.dismiss);
  });
});

describe('security requests', () => {
  it.each(['request', 'inline'] as const)('start with a delay, even alone on the screen (%s)', (kind) => {
    const { layers } = setup();
    const onArm = vi.fn();
    expect(layers.isGuarded(layers.add({ kind, onArm }))).toBe(true);
    expect(onArm).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('delay the second question of a session like the first', () => {
    const { clock, layers } = setup();
    const bastion = layers.add({ kind: 'inline' });
    clock.time += 5000;
    layers.remove(bastion);
    expect(layers.isGuarded(layers.add({ kind: 'inline' }))).toBe(true);
  });

  it('say whether a sheet was in the way', () => {
    const { layers } = setup();
    const onArm = vi.fn();
    layers.add({ kind: 'request', onArm });
    layers.remove(layers.add({ kind: 'sheet' }));
    expect(onArm.mock.calls).toEqual([[false], [true]]);
  });

  it.each(['settings', 'palette'])('come in front of the %s, delayed', (name) => {
    const { clock, layers } = setup();
    layers.add({ kind: 'sheet', name });
    const request = layers.add({ kind: 'request' });
    expect(layers.top()).toBe(request);
    expect(layers.isGuarded(request)).toBe(true);
    clock.time += GUARD_MS;
    expect(layers.isGuarded(request)).toBe(false);
  });

  it('are delayed again once a sheet that covered them closes', () => {
    const { clock, layers } = setup();
    const request = layers.add({ kind: 'request' });
    const palette = layers.add({ kind: 'sheet', name: 'palette' });
    expect(layers.top()).toBe(palette);
    clock.time += 5000;
    layers.remove(palette);
    expect(layers.isGuarded(request)).toBe(true);
  });

  it('delay a request shown in its pane after a sheet covered it', () => {
    const { layers } = setup();
    const request = layers.add({ kind: 'inline' });
    const settings = layers.add({ kind: 'sheet' });
    layers.remove(settings);
    expect(layers.isGuarded(request)).toBe(true);
  });

  it('are answered one after the other, each delayed, the first one first', () => {
    const { clock, layers } = setup();
    layers.add({ kind: 'sheet' });
    const first = layers.add({ kind: 'request' });
    const second = layers.add({ kind: 'request' });
    expect(layers.top()).toBe(first);
    clock.time += 5000;
    layers.remove(first);
    expect(layers.top()).toBe(second);
    expect(layers.isGuarded(second)).toBe(true);
  });

  it('close an open menu and are delayed', () => {
    const { layers } = setup();
    const dismiss = vi.fn();
    layers.add({ kind: 'menu', dismiss });
    expect(layers.hasOverlay()).toBe(true);
    expect(layers.isGuarded(layers.add({ kind: 'request' }))).toBe(true);
    expect(dismiss).toHaveBeenCalledOnce();
  });
});
