import React, { useState } from 'react';
import { Box, Text, useInput } from 'ink';
import SelectInput from 'ink-select-input';
import TextInput from 'ink-text-input';
import Spinner from 'ink-spinner';
import htm from 'htm';

export const html = htm.bind(React.createElement);

const Item = ({ isSelected, label }) => html`<${Text} color=${isSelected ? 'cyan' : undefined} bold=${isSelected}>${label}<//>`;

export function Menu({ title, hint, items, onSelect, onBack, limit = 14 }) {
  useInput((_, key) => key.escape && onBack?.());
  return html`<${Box} flexDirection="column">
    ${title && html`<${Text} bold color="yellow">${title}<//>`}
    ${hint && html`<${Text} dimColor>${hint}<//>`}
    <${SelectInput} items=${items.map((it, i) => ({ key: String(i), ...it }))} onSelect=${(it) => onSelect(it.value, it)} itemComponent=${Item} limit=${limit} />
    ${onBack && html`<${Text} dimColor>↑↓ mover · Enter elegir · Esc volver<//>`}
  <//>`;
}

export function Ask({ label, hint, initial = '', onSubmit, onCancel }) {
  const [value, setValue] = useState(initial);
  useInput((_, key) => key.escape && onCancel?.());
  return html`<${Box} flexDirection="column">
    <${Text} bold color="yellow">${label}<//>
    ${hint && html`<${Text} dimColor>${hint}<//>`}
    <${Box}><${Text} color="cyan">› <//><${TextInput} value=${value} onChange=${setValue} onSubmit=${(v) => onSubmit(v.trim())} /><//>
    <${Text} dimColor>Enter confirmar · Esc cancelar<//>
  <//>`;
}

// Selection order is preserved: it becomes the pipeline order.
export function MultiSelect({ title, items, initial = [], onSubmit, onCancel, height = 14 }) {
  const [cursor, setCursor] = useState(0);
  const [picked, setPicked] = useState(initial.filter((v) => items.some((i) => i.value === v)));
  useInput((input, key) => {
    if (key.escape) return onCancel?.();
    if (key.return) return onSubmit(picked);
    if (key.upArrow) setCursor((c) => (c - 1 + items.length) % items.length);
    if (key.downArrow) setCursor((c) => (c + 1) % items.length);
    if (key.pageDown) setCursor((c) => Math.min(c + height, items.length - 1));
    if (key.pageUp) setCursor((c) => Math.max(c - height, 0));
    if (input === ' ') {
      const v = items[cursor].value;
      setPicked((p) => (p.includes(v) ? p.filter((x) => x !== v) : [...p, v]));
    }
  });
  const start = Math.min(Math.max(cursor - Math.floor(height / 2), 0), Math.max(items.length - height, 0));
  const view = items.slice(start, start + height);
  return html`<${Box} flexDirection="column">
    <${Text} bold color="yellow">${title} <${Text} dimColor>(${picked.length} elegidas · ${cursor + 1}/${items.length})<//><//>
    ${view.map((it, i) => {
      const idx = start + i;
      const order = picked.indexOf(it.value);
      return html`<${Text} key=${it.value} color=${idx === cursor ? 'cyan' : undefined} wrap="truncate-end">
        ${idx === cursor ? '❯ ' : '  '}${order >= 0 ? `[${order + 1}]` : '[ ]'} ${it.label}<//>`;
    })}
    <${Text} dimColor>Espacio marcar (el orden importa) · Enter guardar · Esc cancelar · RePág/AvPág saltar<//>
  <//>`;
}

export function LogPanel({ lines, busy, height = 10 }) {
  const tail = lines.slice(-height);
  return html`<${Box} flexDirection="column" borderStyle="round" borderColor=${busy ? 'cyan' : 'gray'} paddingX=${1} marginTop=${1}>
    <${Text} bold>${busy ? html`<${Text} color="cyan"><${Spinner} type="dots" /> ${busy}<//>` : 'Registro'}<//>
    ${tail.length ? tail.map((l, i) => html`<${Text} key=${i} wrap="truncate-end" dimColor=${!/^[✔✖⚠]/.test(l)}>${l}<//>`) : html`<${Text} dimColor>—<//>`}
  <//>`;
}

export function Header({ crumbs }) {
  return html`<${Box} marginBottom=${1}>
    <${Text} backgroundColor="#ff4d2e" color="black" bold> REELFORGE <//>
    <${Text} dimColor> ${crumbs.join(' › ')}<//>
  <//>`;
}
