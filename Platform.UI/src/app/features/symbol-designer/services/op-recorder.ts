import { EditOp, SymbolCommand } from '../models/symbol-command.model';
import { PartMeta } from '../models/symbol-part.model';
import { SymbolDocument } from '../models/symbol.model';
import { revertCommand } from './symbol-history.service';

/**
 * Applies ops live while recording them, then reverts. The returned command is
 * therefore guaranteed to replay exactly (insert positions are captured from the
 * real intermediate states, not predicted).
 */
export class OpRecorder {
  readonly ops: EditOp[] = [];
  constructor(private readonly doc: SymbolDocument) {}

  attr(el: Element, name: string, value: string | null): void {
    const before = el.getAttribute(name);
    if (before === value) return;
    this.ops.push({ kind: 'attr', el, name, before, after: value });
    if (value === null) el.removeAttribute(name);
    else el.setAttribute(name, value);
  }

  text(el: Element, value: string): void {
    const before = el.textContent ?? '';
    if (before === value) return;
    this.ops.push({ kind: 'text', el, before, after: value });
    el.textContent = value;
  }

  meta(el: Element, value: PartMeta): void {
    const before = this.doc.meta.get(el) ?? null;
    this.ops.push({ kind: 'meta', el, before, after: value });
    this.doc.meta.set(el, value);
  }

  move(node: Element, toParent: Element | null, toNext: Node | null): void {
    this.ops.push({
      kind: 'node',
      node,
      fromParent: node.parentElement,
      fromNext: node.nextSibling,
      toParent,
      toNext,
    });
    if (toParent) toParent.insertBefore(node, toNext);
    else node.remove();
  }

  finish(extra: Omit<SymbolCommand, 'ops'> = {}): SymbolCommand | null {
    const cmd: SymbolCommand = { ops: this.ops, ...extra };
    revertCommand(this.doc, cmd);
    return this.ops.length ? cmd : null;
  }
}
