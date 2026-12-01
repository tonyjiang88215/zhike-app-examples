import React, { type ReactNode } from 'react';
import { Divider, Icon, NativeDOM, ScrollViewport, Stack, type AppIconName, type ScrollViewportRequest, type ScrollViewportSnapshot } from '@77-zhike/app-sdk/ui';

export type MeetingRecord = { label: '客户' | '商机'; name: string; accountName: string };

const styles = `
  :host { color: var(--foreground); }
  .meeting { width: min(540px, calc(100vw - 90px)); height: min(464px, calc(100dvh - 144px));
    min-width: 0; display: flex; flex-direction: column; }
  .meeting-frame { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .meeting h2, .meeting h3, .meeting p, .meeting dl, .meeting dd { margin: 0; }
  .meeting h2 { font-size: 16px; font-weight: 600; line-height: 1.5; }
  .meeting .meeting-view-title { flex: 0 0 auto; margin-bottom: 8px; }
  .meeting h3 { font-size: 14px; font-weight: 600; line-height: 1.5; }
  .meeting p { font-size: 14px; line-height: 1.55; }
  .meeting .muted { color: var(--muted-foreground); font-size: 13px; font-weight: 400; }
  .meeting-context { display: flex; align-items: center; gap: 12px; flex: 0 0 auto;
    min-width: 0; padding: 6px 0; margin-bottom: 4px; border-radius: var(--radius); }
  .meeting-context__text { flex: 1; min-width: 0; display: grid; gap: 4px; }
  .meeting-context strong, .meeting-context .muted { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .meeting button.meeting-back { flex: 0 0 36px; padding: 0; justify-content: center; }
  .meeting .meeting-mobile { display: none; }
  .meeting-body { display: grid; align-content: start; gap: 12px; padding: 8px 0 12px; min-width: 0; }
  .meeting-period { display: grid; gap: 8px; }
  .meeting-recording-note { border-top: 1px solid var(--border); padding-top: 12px; }
  .meeting-form { display: contents; }
  .meeting-footer { flex: 0 0 auto; display: flex; flex-wrap: wrap; align-items: center;
    justify-content: flex-end; gap: 8px; border-top: 1px solid var(--border); padding-top: 12px; }
  .meeting button { min-height: 36px; border: 1px solid var(--border);
    border-radius: var(--radius); padding: 6px 12px; background: var(--popover);
    color: var(--foreground); font-size: 14px; font-weight: 600; line-height: 1.4; }
  .meeting button:hover:not(:disabled) { background: var(--muted); }
  .meeting button:active:not(:disabled) { background: var(--secondary); }
  .meeting button:focus-visible, .meeting input:focus-visible, .meeting a:focus-visible {
    outline: 2px solid var(--ring); outline-offset: -2px; }
  .meeting button:disabled { opacity: .55; }
  .meeting button.primary, .meeting-actions.primary button { background: var(--primary); color: var(--primary-foreground); border-color: var(--primary); }
  .meeting button.primary:hover:not(:disabled), .meeting-actions.primary button:hover { background: color-mix(in srgb, var(--primary) 90%, var(--foreground)); }
  .meeting .ghost { border-color: transparent; background: transparent; }
  .meeting .selected { background: color-mix(in srgb, var(--primary) 10%, var(--background)); border-color: transparent; }
  .meeting-actions button { display: inline-flex; gap: 4px; align-items: center; justify-content: center; }
  .meeting-actions button svg { width: 12px; height: 12px; flex: 0 0 auto; }
  .meeting-actions .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden;
    clip-path: inset(50%); white-space: nowrap; }
  .meeting-row { display: flex; align-items: center; min-width: 0; gap: 12px; }
  .meeting-list { display: grid; gap: 0; padding: 0; margin: 0; list-style: none; min-width: 0; }
  .meeting-list > * + * { border-top: 1px solid var(--border); }
  .meeting-list > li { min-width: 0; }
  .meeting-list--entries { gap: 16px; }
  .meeting-list--entries > li + li { border: 0; }
  .meeting .meeting-choice { width: 100%; min-height: 56px; text-align: start; padding: 8px;
    border-color: transparent; background: transparent; }
  .meeting .meeting-choice--featured { background: color-mix(in srgb, var(--primary) 10%, var(--background)); }
  .meeting-list--entries .meeting-choice { min-height: 64px; padding: 10px 12px; }
  .meeting .meeting-list--minutes .meeting-choice { min-height: 68px; padding: 12px; }
  .meeting-list--minutes .meeting-trailing--desktop { flex-basis: 108px; color: var(--foreground); }
  .meeting-follow-up { border-top: 1px solid var(--border); padding-top: 8px; }
  .meeting-row__text { flex: 1; min-width: 0; display: grid; gap: 4px; overflow-wrap: anywhere; }
  .meeting-icon { flex: 0 0 32px; width: 32px; height: 32px; display: grid; place-items: center;
    background: var(--card); border-radius: var(--radius); color: var(--foreground); }
  .meeting-icon svg { width: 20px; height: 20px; }
  .meeting-trailing { flex: 0 0 auto; color: var(--muted-foreground); font-size: 13px; }
  .meeting-chevron { display: none; }
  .meeting-section, .meeting-card, .meeting-notice { display: grid; align-content: start; gap: 8px; min-width: 0; }
  .meeting-card { border: 1px solid var(--border); border-radius: var(--radius); padding: 12px; background: var(--card); }
  .meeting .meeting-card.meeting-row { display: flex; align-items: center; }
  .meeting-card dd { overflow-wrap: anywhere; }
  .meeting-selectable { user-select: text; }
  .meeting-card dt { color: var(--muted-foreground); font-size: 13px; }
  .meeting-notice { padding: 12px; border-radius: var(--radius); background: color-mix(in srgb, var(--primary) 10%, var(--background)); }
  .meeting-notice--icon { display: flex; align-items: center; gap: 8px; min-height: 72px; }
  .meeting-notice--icon .meeting-icon { background: var(--background); }
  .meeting-rule { border: 0; border-top: 1px solid var(--border); margin: 0; }
  .meeting-field { display: grid; align-content: start; gap: 8px; width: 100%; min-width: 0; }
  .meeting-field label, .meeting legend { font-size: 13px; font-weight: 600; }
  .meeting-field input { width: 100%; min-width: 0; min-height: 36px; border: 1px solid var(--border);
    border-radius: calc(var(--radius) - 2px); padding: 6px 12px; background: var(--popover); color: var(--foreground);
    font-size: 14px; }
  .meeting-field input::placeholder { color: var(--muted-foreground); }
  .meeting-field--topic { max-width: 440px; }
  .meeting-field--link { max-width: 504px; }
  .meeting-field--number { max-width: 240px; }
  .meeting-field--date { max-width: 224px; }
  .meeting-field--search { max-width: 320px; }
  .meeting-search-field { position: relative; }
  .meeting-search-field > span { position: absolute; inset-inline-start: 12px; top: 50%;
    transform: translateY(-50%); display: flex; pointer-events: none; }
  .meeting-search-field input { padding-inline-start: 40px; }
  .meeting-search, .meeting-search-group, .meeting-list-title { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .meeting-search, .meeting-list-title { justify-content: space-between; }
  .meeting-search-group { flex: 1; }
  .meeting-link-mobile { display: none; }
  .meeting-check { display: flex; align-items: center; gap: 8px; min-height: 36px; font-size: 14px; cursor: pointer; }
  .meeting-check input { flex: 0 0 auto; accent-color: var(--foreground); width: 16px; height: 16px; margin: 0; }
  .meeting fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
  .meeting legend { padding: 0 0 8px; }
  .meeting-pills { display: flex; flex-wrap: wrap; gap: 8px; }
  .meeting-list-toolbar { display: flex; justify-content: flex-end; }
  .meeting-bookings { gap: 12px; }
  .meeting-bookings > li { border: 1px solid var(--border); border-radius: var(--radius); background: var(--card); }
  .meeting-booking { display: grid; gap: 12px; padding: 12px; }
  .meeting-booking-actions { justify-content: flex-end; gap: 8px; padding-top: 10px; border-top: 1px solid var(--border); }
  .meeting-booking .meeting-title-row { align-items: flex-start; }
  .meeting-booking .meeting-title-row h3 { flex: 1; min-width: 0; }
  .meeting-badge { flex: 0 0 auto; border-radius: calc(var(--radius) - 2px); padding: 2px 8px;
    background: var(--secondary); color: var(--secondary-foreground); font-size: 12px; }
  .meeting-badge--scheduled { background: color-mix(in srgb, var(--primary) 10%, var(--background)); }
  .meeting-title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .meeting-clip { white-space: pre-wrap; overflow-wrap: anywhere; }
  @media (max-width: 639px) {
    .meeting { width: 100%; height: calc(100dvh - 94px - env(safe-area-inset-bottom, 0px)); }
    .meeting-context { background: var(--card); padding: 8px 12px; margin-bottom: 8px; }
    .meeting-body { gap: 12px; }
    .meeting button, .meeting-field input, .meeting-check { min-height: 44px; }
    .meeting-field input { font-size: 16px; }
    .meeting .meeting-choice { min-height: 64px; }
    .meeting-list--entries { gap: 12px; }
    .meeting-list--entries > li + li { padding-top: 12px; border-top: 1px solid var(--border); }
    .meeting .meeting-list--minutes .meeting-choice { padding: 8px 0; }
    .meeting-check { min-height: 56px; }
    .meeting-check input { width: 20px; height: 20px; }
    .meeting button.meeting-back { flex-basis: 44px; display: inline-flex; }
    .meeting-context:has(.meeting-back) { gap: 4px; padding-inline-start: 4px; }
    .meeting-footer > * { flex: 1 1 112px; }
    .meeting-footer .meeting-actions button { width: 100%; }
    .meeting-footer > .primary, .meeting-footer > .meeting-actions { flex-grow: 2; }
    .meeting-reserve-submit > slot::slotted(div) { display: grid; min-height: 44px; align-content: center; }
    .meeting-chevron, .meeting-link-mobile { display: inline-flex; }
    .meeting .meeting-desktop, .meeting .meeting-link-desktop, .meeting .meeting-search-submit,
    .meeting .meeting-trailing--desktop { display: none; }
    .meeting .meeting-mobile { display: revert; }
    .meeting-footer:has(.meeting-desktop):not(:has(> :not(.meeting-desktop))) { display: none; }
    .meeting-field--search, .meeting-field--topic, .meeting-field--link { max-width: none; }
    .meeting-field--number { max-width: 228px; }
    .meeting-pills > * { flex: 1; padding-inline: 4px; }
    .meeting-booking > .meeting-row > .meeting-icon { display: none; }
    .meeting-booking-actions .meeting-actions button { min-width: 112px; }
  }
`;

export function MeetingDialogShell({ title, children, footer }: { title?: string; children: ReactNode; footer?: ReactNode }) {
  // 授权控件按公开合同放在 NativeDOM 外，正文与页脚仍保持同一固定高度。
  const content = <NativeDOM label="飞书会议操作" styles={styles + (footer ? `
    .meeting { height: min(412px, calc(100dvh - 196px)); }
    @media (max-width: 639px) { .meeting { height: calc(100dvh - 146px - env(safe-area-inset-bottom, 0px)); } }
  ` : '')}>
    <section className="meeting">
      {title && <h2 className="meeting-view-title">{title}</h2>}
      {children}
    </section>
  </NativeDOM>;
  return footer ? <Stack gap="none">{content}<Divider /><Stack direction="row" justify="end" align="center"
    style={{ height: 51, gap: 8, paddingTop: 12 }}>{footer}</Stack></Stack> : content;
}

export function MeetingFrame({ record, back, footer, children, submit, viewport }: {
  record?: MeetingRecord;
  back?: { label: string; onClick(): void; disabled?: boolean; footerLabel?: string; showFooterOnMobile?: boolean };
  footer?: ReactNode;
  children: ReactNode;
  submit?: () => void | Promise<void>;
  viewport?: { request?: ScrollViewportRequest; onViewportChange(snapshot: ScrollViewportSnapshot): void };
}) {
  const contextBack = back && !back.showFooterOnMobile && <button type="button"
    className={`ghost meeting-back meeting-row${back.footerLabel ? ' meeting-mobile' : ''}`} aria-label={back.label}
    disabled={back.disabled ?? false} onClick={back.onClick}><Icon name="chevron-left" size="small" /></button>;
  const content = <>
    {record && <div className="meeting-context">
      {contextBack}
      <span className="meeting-icon" aria-hidden="true"><Icon name={record.label === '客户' ? 'shield-check' : 'file-text'} /></span>
      <div className="meeting-context__text">
        <strong title={record.name}>{record.label} / {record.name}</strong>
        <span className="muted" title={record.accountName}>
          {record.label === '商机' ? `关联客户 · ${record.accountName}` : '会议资料将保存到当前客户'}
        </span>
      </div>
    </div>}
    <ScrollViewport label="飞书会议内容" axis="vertical" style={{ flexGrow: 1, flexBasis: 0, minHeight: 0 }}
      {...(viewport ? { request: viewport.request, onViewportChange: viewport.onViewportChange } : {})}>
      <div className="meeting-body">{children}</div>
    </ScrollViewport>
    {(footer || back?.footerLabel) && <footer className="meeting-footer">
      {back?.footerLabel && <button type="button" className={back.showFooterOnMobile ? '' : 'meeting-desktop'} aria-label={back.label}
        disabled={back.disabled ?? false} onClick={back.onClick}>{back.footerLabel}</button>}
      {footer}
    </footer>}
  </>;
  return <div className="meeting-frame">
    {submit ? <form className="meeting-form" onSubmit={submit}>{content}</form> : content}
  </div>;
}

export function MeetingRow({ title, detail, mobileDetail, icon, featured, action, disabled, onClick }: {
  title: string; detail?: string; mobileDetail?: string; icon: AppIconName; featured?: boolean;
  action?: string; disabled?: boolean; onClick(): void | Promise<void>;
}) {
  return <button className={`meeting-row meeting-choice${featured ? ' meeting-choice--featured' : ''}`}
    type="button" disabled={disabled ?? false} onClick={onClick}>
    <span className="meeting-icon" aria-hidden="true"><Icon name={icon} /></span>
    <span className="meeting-row__text"><strong>{title}</strong>
      {detail && <span className={mobileDetail ? 'muted meeting-desktop' : 'muted'}>{detail}</span>}
      {mobileDetail && <span className="muted meeting-mobile">{mobileDetail}</span>}
    </span>
    {action && <span className="meeting-trailing meeting-trailing--desktop">{action}</span>}
    <span className={`meeting-trailing${action ? ' meeting-chevron' : ''}`} aria-hidden="true"><Icon name="chevron-right" size="small" /></span>
  </button>;
}

export function Notice({ title, detail, alert, icon }: { title: string; detail?: string; alert?: boolean; icon?: AppIconName }) {
  return <div className={icon ? 'meeting-notice meeting-notice--icon' : 'meeting-notice'} role={alert ? 'alert' : 'status'}>
    {icon && <span className="meeting-icon" aria-hidden="true"><Icon name={icon} /></span>}
    <div className="meeting-row__text"><h3>{title}</h3>{detail && <p className="muted">{detail}</p>}</div>
  </div>;
}
