import React, { createContext, useCallback, useContext, useRef, type ReactNode } from 'react';
import type * as SDK from '@77-zhike/app-sdk/ui';
import { ZhikeLink as SDKLink, Chart as SDKChart } from '@77-zhike/app-sdk/ui';
export { Icon, FilterSelect } from '@77-zhike/app-sdk/ui';
export function Link({ className = '', ...props }: SDK.ZhikeLinkProps & { className?: string }) { return <span className={`native-link ${className}`}><SDKLink {...props} /></span>; }

const gaps = { none: 0, extraSmall: 4, small: 8, medium: 12, large: 20, extraLarge: 28 };
export function Stack({ direction = 'column', gap = 'medium', align, justify, wrap, children }: SDK.StackProps) {
  return <div className="native-stack" style={{ display: 'flex', flexDirection: direction, gap: gaps[gap], minWidth: 0,
    ...(align ? { alignItems: { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch' }[align] } : {}),
    ...(justify ? { justifyContent: { start: 'flex-start', center: 'center', end: 'flex-end', between: 'space-between' }[justify] } : {}),
    ...(wrap ? { flexWrap: 'wrap' } : {}) }}>{children}</div>;
}
export function Button({ variant = 'default', type = 'button', disabled, pending, onClick, children, label, className = '', autoFocus, 'aria-expanded': expanded, 'aria-controls': controls, 'aria-pressed': pressed }: Omit<SDK.ButtonProps, 'children'> & Pick<React.AriaAttributes, 'aria-expanded' | 'aria-controls' | 'aria-pressed'> & { children?: ReactNode; className?: string; autoFocus?: boolean }) {
  const latestClick = useRef(onClick); latestClick.current = onClick;
  // 输入导致 Worker 重绘时保留按钮回调身份，让 Host 在途点击使用最新闭包。
  const activate = useCallback(() => latestClick.current?.(), []);
  return <button type={type} className={`native-button ${variant}${className ? ` ${className}` : ''}`} disabled={disabled || pending} aria-busy={Boolean(pending)} aria-label={label}
    aria-expanded={expanded} aria-controls={controls} aria-pressed={pressed} autoFocus={autoFocus} onClick={onClick ? activate : undefined}>{children ?? label}</button>;
}
export function StatusGlyph({ kind = 'clock' }: { kind?: 'clock' | 'check' | 'trend' | 'help' }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === 'check' ? <path d="m5 12 4 4L19 6" /> : kind === 'trend' ? <path d="m3 17 6-6 4 4 8-10M15 5h6v6" /> : <><circle cx="12" cy="12" r="9" /><path d={kind === 'help' ? 'M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4M12 16h.01' : 'M12 7v5l3 2'} /></>}
  </svg>;
}
export function Badge({ color = 'grey', children }: SDK.BadgeProps) {
  return <span className={`native-chip ${color}`}><StatusGlyph kind={color === 'green' ? 'check' : color === 'grey' ? 'help' : 'clock'} />{children}</span>;
}
export function Banner({ tone = 'info', title, children }: SDK.BannerProps) { return <div className={`native-banner ${tone}`} role="alert">{title ? <strong>{title}</strong> : null}{children}</div>; }
export function Section({ title, description, variant = 'card', children }: SDK.SectionProps) {
  return <section className={`native-section ${variant}`}><header><h2>{title}</h2>{description ? <p className="native-caption">{description}</p> : null}</header>{children}</section>;
}
export function Grid({ columns, maxColumns, children, gap = 'medium' }: SDK.GridProps) {
  return <div className="native-grid" style={{ gap: gaps[gap], gridTemplateColumns: `repeat(${maxColumns === 'auto' ? 2 : maxColumns ?? (columns === 'three' ? 3 : columns === 'two' ? 2 : 1)}, minmax(0,1fr))` }}>{children}</div>;
}
export function EmptyState({ title, description, children }: SDK.EmptyStateProps) { return <section className="native-empty"><h2>{title}</h2><p className="native-caption">{description}</p>{children}</section>; }
export function LoadingState({ label = '读取中…' }: SDK.LoadingStateProps) { return <p role="status" className="native-caption">{label}</p>; }
export function Skeleton({ label = '读取中', lines = 2, width = 'medium' }: SDK.SkeletonProps) {
  return <span className={`native-skeleton ${width}`} role="status" aria-label={label}>{Array.from({ length: lines }, (_, index) => <span key={index} aria-hidden="true" />)}</span>;
}
export function Divider() { return <hr className="native-divider" />; }
function Title({ level = 2, children }: SDK.TypographyTitleProps) { return React.createElement(`h${level}`, {}, children); }
function Body({ variant, children }: SDK.TypographyBodyProps) { return <p className={variant === 'strong' ? 'native-strong' : ''}>{children}</p>; }
function Caption({ children }: SDK.TypographyCaptionProps) { return <p className="native-caption">{children}</p>; }
export const Typography = { Title, Body, Caption };

const TabContext = createContext({ value: '', change: (_value: string): void => {} });
export function Tabs({ value, onValueChange, children }: SDK.TabsProps) { return <TabContext.Provider value={{ value, change: next => { void onValueChange(next); } }}>{children}</TabContext.Provider>; }
export function TabsList({ label, children }: SDK.TabsListProps) {
  return <div role="tablist" aria-label={label} className={label === '管理视角' || label === '经营责任视角' ? 'native-segmented' : 'native-tabs'}>{children}</div>;
}
export function TabsTrigger({ value, disabled, children }: SDK.TabsTriggerProps) {
  const tabs = useContext(TabContext);
  return <button type="button" role="tab" aria-selected={tabs.value === value} disabled={disabled} onClick={() => tabs.change(value)}>{children}</button>;
}
function Header({ children }: SDK.TableHeaderProps) { return <thead><tr>{children}</tr></thead>; }
function HeaderCell({ children }: SDK.TableHeaderCellProps) { return <th scope="col">{children}</th>; }
function TableBody({ children }: SDK.TableBodyProps) { return <tbody>{children}</tbody>; }
function Row({ children }: SDK.TableRowProps) { return <tr>{children}</tr>; }
function Cell({ children }: SDK.TableCellProps) { return <td>{children}</td>; }
function NativeTable({ label, caption, children }: SDK.TableProps) { return <div className="native-table-scroll"><table className="native-table" aria-label={label}>{caption ? <caption>{caption}</caption> : null}{children}</table></div>; }
export const Table = Object.assign(NativeTable, { Header, HeaderCell, Body: TableBody, Row, Cell });
function NativeDescriptions({ title, children }: SDK.DescriptionListProps) { return <section>{title ? <h2>{title}</h2> : null}<dl className="native-descriptions">{children}</dl></section>; }
function DescriptionItem({ label, children }: SDK.DescriptionListItemProps) { return <div><dt>{label}</dt><dd>{children}</dd></div>; }
export const DescriptionList = Object.assign(NativeDescriptions, { Item: DescriptionItem });

/** 由 Host 使用与分析报表相同的 TanStack Chart；Worker 只提交数据与选择回调。 */
export function Chart(props: SDK.ChartProps) { return <SDKChart {...props} />; }
