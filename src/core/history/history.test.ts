import { describe, expect, it, vi } from 'vitest';
import { ImageDocument } from '../document/document';
import type { Command } from './command';
import { CompoundCommand } from './command';
import { History } from './history';

/** Commande factice : ajoute `delta` à un compteur partagé. */
class Add implements Command {
  constructor(
    readonly state: { n: number },
    readonly delta: number,
    readonly byteSize = 0,
    readonly label = `+${delta}`,
  ) {}
  apply() {
    this.state.n += this.delta;
  }
  revert() {
    this.state.n -= this.delta;
  }
}

function setup(options = {}) {
  const doc = new ImageDocument(1, 1);
  const history = new History(doc, options);
  return { history, state: { n: 0 } };
}

describe('History', () => {
  it('executes, undoes and redoes', () => {
    const { history, state } = setup();
    history.execute(new Add(state, 1));
    history.execute(new Add(state, 10));
    expect(state.n).toBe(11);
    expect(history.undo()).toBe(true);
    expect(state.n).toBe(1);
    expect(history.redo()).toBe(true);
    expect(state.n).toBe(11);
    expect(history.redo()).toBe(false);
  });

  it('does nothing when there is nothing to undo', () => {
    const { history } = setup();
    expect(history.canUndo).toBe(false);
    expect(history.undo()).toBe(false);
  });

  it('push records without applying', () => {
    const { history, state } = setup();
    history.push(new Add(state, 5));
    expect(state.n).toBe(0);
    history.undo();
    expect(state.n).toBe(-5);
  });

  it('drops the redo branch on a new action', () => {
    const { history, state } = setup();
    history.execute(new Add(state, 1));
    history.execute(new Add(state, 2));
    history.undo();
    history.execute(new Add(state, 100));
    expect(history.entries.map((e) => e.label)).toEqual(['+1', '+100']);
    expect(history.canRedo).toBe(false);
  });

  it('jumps to any position', () => {
    const { history, state } = setup();
    for (const d of [1, 2, 4, 8]) history.execute(new Add(state, d));
    history.goTo(1);
    expect(state.n).toBe(1);
    history.goTo(3);
    expect(state.n).toBe(7);
    history.goTo(0);
    expect(state.n).toBe(0);
    expect(() => history.goTo(5)).toThrow(RangeError);
  });

  it('limits the number of steps, dropping the oldest', () => {
    const { history, state } = setup({ maxSteps: 3 });
    for (let i = 1; i <= 5; i++) history.execute(new Add(state, i));
    expect(history.entries.map((e) => e.label)).toEqual(['+3', '+4', '+5']);
    expect(history.position).toBe(3);
    history.goTo(0);
    expect(state.n).toBe(3); // 1 + 2 ne sont plus annulables
  });

  it('limits memory but always keeps the latest step', () => {
    const { history, state } = setup({ maxBytes: 100 });
    history.execute(new Add(state, 1, 60));
    history.execute(new Add(state, 2, 60));
    expect(history.entries).toHaveLength(1);
    expect(history.byteSize).toBe(60);
    history.execute(new Add(state, 3, 500));
    expect(history.entries.map((e) => e.label)).toEqual(['+3']);
  });

  it('tracks the clean (saved) state', () => {
    const { history, state } = setup();
    expect(history.isClean).toBe(true);
    history.execute(new Add(state, 1));
    expect(history.isClean).toBe(false);
    history.markClean();
    history.execute(new Add(state, 2));
    history.undo();
    expect(history.isClean).toBe(true);
    history.undo();
    expect(history.isClean).toBe(false);
    // Une nouvelle branche rend l'état sauvegardé inatteignable.
    history.execute(new Add(state, 3));
    history.undo();
    expect(history.isClean).toBe(false);
  });

  it('loses the clean state when it is trimmed away', () => {
    const { history, state } = setup({ maxSteps: 2 });
    history.markClean();
    for (let i = 0; i < 3; i++) history.execute(new Add(state, 1));
    history.goTo(0);
    expect(history.isClean).toBe(false);
  });

  it('merges commands that accept it', () => {
    const { history, state } = setup();
    class Mergeable extends Add {
      merge(next: Command) {
        if (!(next instanceof Mergeable)) return false;
        (this as { delta: number }).delta += next.delta;
        return true;
      }
    }
    history.execute(new Mergeable(state, 1));
    history.execute(new Mergeable(state, 2));
    expect(history.entries).toHaveLength(1);
    history.undo();
    expect(state.n).toBe(0);
  });

  it('emits change and bumps version', () => {
    const { history, state } = setup();
    const listener = vi.fn();
    history.events.on('change', listener);
    const v = history.version;
    history.execute(new Add(state, 1));
    history.undo();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(history.version).toBe(v + 2);
  });

  it('rejects reentrant calls', () => {
    const { history } = setup();
    const evil: Command = {
      label: 'evil',
      byteSize: 0,
      apply: () => history.undo(),
      revert: () => undefined,
    };
    history.execute({ label: 'x', byteSize: 0, apply: () => undefined, revert: () => undefined });
    expect(() => history.execute(evil)).toThrow(/réentrant/);
  });

  it('clears everything', () => {
    const { history, state } = setup();
    history.execute(new Add(state, 1));
    history.clear();
    expect([history.entries.length, history.position, history.byteSize]).toEqual([0, 0, 0]);
    expect(history.isClean).toBe(true);
  });
});

describe('CompoundCommand', () => {
  it('applies in order and reverts in reverse order', () => {
    const log: string[] = [];
    const step = (name: string): Command => ({
      label: name,
      byteSize: 3,
      apply: () => log.push(`do ${name}`),
      revert: () => log.push(`undo ${name}`),
    });
    const doc = new ImageDocument(1, 1);
    const compound = new CompoundCommand('group', [step('a'), step('b')]);
    expect(compound.byteSize).toBe(6);
    compound.apply(doc);
    compound.revert(doc);
    expect(log).toEqual(['do a', 'do b', 'undo b', 'undo a']);
  });
});
