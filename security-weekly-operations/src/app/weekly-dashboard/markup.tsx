import { createElement, Fragment, memo, useCallback, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { parseFragment, type DefaultTreeAdapterMap } from 'parse5';
import type { NativeDOMEvent } from '@77-zhike/app-sdk/ui';
import type { Signal } from '../../shared/dashboard.js';

type Node = DefaultTreeAdapterMap['childNode'];
export interface MarkupOptions {
  action: (name: string, value: unknown) => void;
  change: (id: string, value: string) => void;
  focus?: { id: string; sequence: number };
  signal?: Signal;
  selectedProject?: string | null;
  scope?: string;
}

const tags = new Set('a article aside b br button circle clipPath code defs details div ellipse em figcaption figure footer g h1 h2 h3 h4 header hr i input label li line main nav ol option p path polygon polyline rect section select small span strong summary svg table tbody td text textarea th thead time title tr tspan ul'.split(' '));
const aliases: Record<string, string> = {
  class: 'className', for: 'htmlFor', colspan: 'colSpan', rowspan: 'rowSpan', tabindex: 'tabIndex',
  viewbox: 'viewBox', preserveaspectratio: 'preserveAspectRatio',
  'stroke-width': 'strokeWidth', 'stroke-linecap': 'strokeLinecap', 'stroke-linejoin': 'strokeLinejoin', 'stroke-dasharray': 'strokeDasharray',
  'fill-rule': 'fillRule', 'clip-rule': 'clipRule', 'clip-path': 'clipPath',
  'font-size': 'fontSize', 'text-anchor': 'textAnchor', 'dominant-baseline': 'dominantBaseline', datetime: 'dateTime',
  readonly: 'readOnly', autofocus: 'autoFocus',
};
const attrs = new Set('id className title role name placeholder value type rows cols colSpan rowSpan tabIndex open disabled readOnly autoFocus width height viewBox preserveAspectRatio d points x y x1 x2 y1 y2 cx cy r rx ry dx dy fill stroke strokeWidth strokeLinecap strokeLinejoin strokeDasharray fillRule clipRule clipPath opacity transform offset fontSize textAnchor dominantBaseline dateTime'.split(' '));
const numericAttrs = new Set(['tabIndex', 'colSpan', 'rowSpan', 'rows', 'cols']);
const booleanAttrs = new Set(['open', 'disabled', 'readOnly', 'autoFocus']);

function styleObject(value: string): CSSProperties {
  return Object.fromEntries(value.split(';').flatMap(part => {
    const pos = part.indexOf(':');
    if (pos < 1) return [];
    const key = part.slice(0, pos).trim(), val = part.slice(pos + 1).trim();
    if (/url\(|expression\(|javascript:/i.test(val)) return [];
    return [[key.startsWith('--') ? key : key.replace(/-([a-z])/g, (_, x: string) => x.toUpperCase()), val]];
  }));
}

const nodeText = (node: Node): string => 'value' in node ? node.value : 'childNodes' in node ? node.childNodes.map(nodeText).join('') : '';

/** 只转换项目自身的固定模板；白名单元素逐个转成 React 节点，仍走 NativeDOM 公共校验。 */
export const Markup = memo(function Markup({ html, options }: { html: string; options: MarkupOptions }) {
  const values = useRef(new Map<string, { action: string; value: unknown }>());
  values.current = new Map();

  // NativeDOM 的事件 dataset 每项最多 256 字符，业务对象留在 Worker 内，只传短键。
  const register = (action: string, value: unknown, path: string) => {
    let hash = 2166136261;
    for (const c of JSON.stringify([action, value])) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
    const key = path + '-' + (hash >>> 0).toString(36);
    values.current.set(key, { action, value });
    return key;
  };

  const click = useCallback((event: NativeDOMEvent) => {
    const { action, value } = event.currentTarget.dataset, entry = values.current.get(value || '');
    if (action && entry && action === entry.action) options.action(action, entry.value);
  }, [options.action]);

  const keyActivate = useCallback((event: NativeDOMEvent & { key?: string }) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const { action, value } = event.currentTarget.dataset, entry = values.current.get(value || '');
    if (action && entry && action === entry.action) options.action(action, entry.value);
  }, [options.action]);

  const change = useCallback((event: NativeDOMEvent) => options.change(event.currentTarget.id, event.currentTarget.value), [options.change]);
  const tree = useMemo(() => parseFragment(html), [html]);

  const render = (node: Node, path: string, headers: string[] = [], columnIndex = 0): ReactNode => {
    if (node.nodeName === '#text') return 'value' in node ? node.value : '';
    if (!('tagName' in node) || !tags.has(node.tagName)) return null;
    const attributes = Object.fromEntries(node.attrs.map(x => [x.name, x.value]));
    const id = attributes.id;
    const props: Record<string, unknown> = { key: path };

    for (const [key, value] of Object.entries(attributes)) {
      const alias = aliases[key] || key;
      if (alias === 'style') props.style = styleObject(value);
      else if (booleanAttrs.has(alias)) props[alias] = true;
      else if (numericAttrs.has(alias)) {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) props[alias] = parsed;
      } else if (attrs.has(alias) || /^(?:aria|data)-[a-z][a-z0-9-]{0,60}$/.test(alias)) {
        props[alias] = value;
      }
    }

    let tag = node.tagName;
    if (tag === 'table') {
      const head = node.childNodes.find(c => 'tagName' in c && c.tagName === 'thead');
      const headingRow = head && 'childNodes' in head ? head.childNodes.find(c => 'tagName' in c && c.tagName === 'tr') : undefined;
      headers = headingRow && 'childNodes' in headingRow ? headingRow.childNodes.filter(c => 'tagName' in c && c.tagName === 'th').map(nodeText) : [];
      if (headers.length) {
        props.className = String(props.className || '') + ' responsive-table';
        props['data-columns'] = String(headers.length);
      }
    }
    if (tag === 'a') {
      tag = 'button';
      props.type = 'button';
      const href = attributes.href || '';
      props['data-action'] = 'navigate';
      props['data-value'] = register('navigate', href, path);
      props.onClick = click;
    }
    if (attributes['data-action']) {
      const action = attributes['data-action'];
      let value: unknown = '';
      try { value = JSON.parse(attributes['data-value'] || '""'); } catch { return null; }
      props['data-value'] = register(action, value, path);
      props.onClick = click;
      if (tag !== 'button') props.onKeyDown = keyActivate;
    }
    if (tag === 'select') {
      const chosen = node.childNodes.find(c => 'tagName' in c && c.tagName === 'option' && c.attrs.some(x => x.name === 'selected'));
      if (chosen && 'attrs' in chosen) props.value = chosen.attrs.find(x => x.name === 'value')?.value || chosen.childNodes.map(c => 'value' in c ? c.value : '').join('');
    }
    if (tag === 'option' && props.value === undefined) {
      props.value = nodeText(node);
    }
    if (['input', 'select', 'textarea'].includes(tag) && id) {
      props.onChange = change;
    }

    const focused = Boolean(id && options.focus?.id === id);
    const activeProj = options.selectedProject || options.signal?.project;
    if (attributes['data-project'] && activeProj === attributes['data-project']) {
      props.className = String(props.className || '') + ' selected-row';
    }
    if (id && options.signal && options.signal.target === id) {
      props.className = String(props.className || '') + ' signal-focused';
    }

    let cellIndex = 0;
    const children = node.childNodes.map((child, i) => render(child, path + '.' + i, headers, tag === 'tr' && 'tagName' in child && ['td', 'th'].includes(child.tagName) ? cellIndex++ : 0));
    // 手机端沿用同一行数据，字段名随单元格显示；不另做一份删减后的数据清单。
    if (tag === 'td' && columnIndex > 0 && headers[columnIndex]) {
      children.unshift(<span key="mobile-label" className="mobile-cell-label">{headers[columnIndex]}</span>);
    }

    if (focused && ['section', 'div', 'article', 'aside', 'main', 'header', 'nav', 'footer'].includes(tag)) {
      children.unshift(<span className="focus-target" tabIndex={-1} autoFocus key={'jump-' + options.focus?.sequence} />);
      return createElement(tag, props, ...children);
    }

    const element = createElement(tag, props, ...children);
    return focused ? <Fragment key={path}><span className="focus-target" tabIndex={-1} autoFocus key={'jump-' + options.focus?.sequence} />{element}</Fragment> : element;
  };

  return <>{tree.childNodes.map((node, i) => render(node, String(i)))}</>;
}, (a, b) =>
  a.html === b.html &&
  a.options.action === b.options.action &&
  a.options.change === b.options.change &&
  a.options.selectedProject === b.options.selectedProject &&
  a.options.scope === b.options.scope &&
  a.options.focus?.id === b.options.focus?.id &&
  a.options.focus?.sequence === b.options.focus?.sequence &&
  a.options.signal?.id === b.options.signal?.id &&
  a.options.signal?.target === b.options.signal?.target &&
  a.options.signal?.project === b.options.signal?.project
);
