import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { showDialog } from '@77-zhike/app-sdk/client';
import { Button, Conversation, NativeDOM, ScrollViewport, SplitLayout, Stack, useConversation, type ScrollViewportSnapshot, type ToolResultView } from '@77-zhike/app-sdk/ui';
import type { DeptKey } from './types.js';
import {
  getDeptStarterQuestions,
  getProjectStarterQuestions,
  isDeptDiagnosis,
  isProjectDiagnosis,
  makeScenarioId,
} from '../../shared/diagnosis.js';
import {
  getDeptAssessmentPrompt,
  getProjectAssessmentPrompt,
  isLanzuoAssessment,
} from '../../shared/assessment-types.js';
import { LanzuoAssessmentReport } from './AssessmentReport.js';
import styles from './cockpit.css?inline';

const TRACE_STYLE = `.lz-tool-trace{font-size:12px;line-height:1.4;color:var(--muted-foreground,#64748b);padding:2px 0}`;

const REPORT_CARD_STYLE = `.lz-assess-card{display:grid;gap:6px;padding:10px 12px;border-radius:10px;border:1px solid color-mix(in srgb,#4f46e5 32%,var(--border,#dce4ec));background:color-mix(in srgb,#4f46e5 7%,var(--popover,#ffffff))}.lz-assess-btn{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;padding:0;border:0;background:none;text-align:left;cursor:pointer;font:600 13px/1.45 var(--font-sans,sans-serif);color:#4f46e5}.lz-assess-btn:hover{text-decoration:underline}.lz-assess-meta{margin:0;font-size:11.5px;line-height:1.45;color:var(--muted-foreground,#64748b)}.lz-assess-err{margin:0;font-size:12px;color:#e11d48}`;

function ProjectDiagnosisTrace(view: ToolResultView) {
  const res = view.result;
  if (!isProjectDiagnosis(res)) return null;
  return (
    <NativeDOM label="项目数据读取依据" styles={TRACE_STYLE}>
      <div className="lz-tool-trace">
        已核对企企ERP同源依据 · {res.scopeTitle}（{res.crossSignals.length} 条交叉线索）
      </div>
    </NativeDOM>
  );
}

function DeptDiagnosisTrace(view: ToolResultView) {
  const res = view.result;
  if (!isDeptDiagnosis(res)) return null;
  return (
    <NativeDOM label="部门数据读取依据" styles={TRACE_STYLE}>
      <div className="lz-tool-trace">
        已核对本部门隔离依据 · {res.roleScope}（{res.crossProjectBottlenecks.length} 项待办）
      </div>
    </NativeDOM>
  );
}

function AssessmentReportCard(view: ToolResultView) {
  const [error, setError] = useState('');
  const report = view.result;
  if (!isLanzuoAssessment(report)) return null;
  const openLabel = `${report.title} · 打开专属报告`;
  return (
    <NativeDOM label={report.title} styles={REPORT_CARD_STYLE}>
      <div className="lz-assess-card">
        <button
          type="button"
          className="lz-assess-btn"
          onClick={() => {
            setError('');
            void showDialog({
              title: report.title,
              size: 'wide',
              Dialog: () => <LanzuoAssessmentReport report={report} />,
            }).catch(() => setError('报告暂时无法打开，请重试。'));
          }}
        >
          {openLabel}
        </button>
        <p className="lz-assess-meta">
          {report.roleBadge} · {report.findings.length} 条专属研判 · {report.decisions.length} 项督办决议
        </p>
        {error ? <p className="lz-assess-err" role="alert">{error}</p> : null}
      </div>
    </NativeDOM>
  );
}

const TOOL_RENDERERS = {
  'read-project-diagnosis': ProjectDiagnosisTrace,
  'read-department-diagnosis': DeptDiagnosisTrace,
  'create-project-assessment': AssessmentReportCard,
  'create-department-assessment': AssessmentReportCard,
};

export interface AnalysisShellProps {
  agentKind: 'project' | 'department';
  /** 项目视角：当前选中的单项目 ID（null 为总览） */
  projectId?: string | null;
  projectName?: string;
  /** 部门视角：当前选中的部门标识 */
  dept?: DeptKey;
  deptName?: string;
  persistenceKey: string;
  /** 将展开按钮透传给主看板顶栏，当右侧收起或窄屏时展示 */
  renderMain: (controls: { showOpenBtn: boolean; openChat: () => void }) => ReactNode;
}

export function AnalysisShell({
  agentKind,
  projectId = null,
  projectName,
  dept = 'sales',
  deptName = '市场销售中心',
  persistenceKey,
  renderMain,
}: AnalysisShellProps) {
  const [chatOpen, setChatOpen] = useState(true);
  const [narrow, setNarrow] = useState(false);
  const [mobileMode, setMobileMode] = useState<'board' | 'chat'>('board');

  const onViewportChange = useCallback((snap: ScrollViewportSnapshot) => {
    if (snap.clientWidth > 0) {
      // 主区隐藏右侧栏后宽度会增加约 380~440px，迟滞区间必须大于侧栏宽度以彻底消除临界视口振荡
      setNarrow((prev) => (prev ? snap.clientWidth < 920 : snap.clientWidth < 440));
    }
  }, []);

  const scopeKey = agentKind === 'project' ? `proj:${projectId ?? 'all'}` : `dept:${dept}`;
  const scopeLabel =
    agentKind === 'project'
      ? projectId && projectName
        ? `单项目 · ${projectName}`
        : '项目总览 · 全盘组合'
      : `部门视角 · ${deptName}`;

  const openChat = useCallback(() => {
    if (narrow) setTimeout(() => setMobileMode('chat'), 0);
    else setTimeout(() => setChatOpen(true), 0);
  }, [narrow]);

  const collapseChat = useCallback(() => {
    if (narrow) setTimeout(() => setMobileMode('board'), 0);
    else setTimeout(() => setChatOpen(false), 0);
  }, [narrow]);

  return (
    <SplitLayout
      resizable
      fillHeight={!narrow}
      persistenceKey={persistenceKey}
      mainHidden={narrow && mobileMode === 'chat'}
      asideHidden={narrow ? mobileMode === 'board' : !chatOpen}
    >
      <SplitLayout.Main>
        <ScrollViewport
          label={scopeLabel}
          axis="vertical"
          style={{ height: '100%', minHeight: 0 }}
          onViewportChange={onViewportChange}
        >
          {renderMain({ showOpenBtn: narrow || !chatOpen, openChat })}
        </ScrollViewport>
      </SplitLayout.Main>

      <SplitLayout.Aside>
        <ConversationPane
          key={scopeKey}
          agentKind={agentKind}
          projectId={projectId}
          projectName={projectName}
          dept={dept}
          deptName={deptName}
          scopeKey={scopeKey}
          scopeLabel={scopeLabel}
          narrow={narrow}
          collapseChat={collapseChat}
        />
      </SplitLayout.Aside>
    </SplitLayout>
  );
}

function ConversationPane({
  agentKind,
  projectId,
  projectName,
  dept,
  deptName,
  scopeKey,
  scopeLabel,
  narrow,
  collapseChat,
}: {
  agentKind: 'project' | 'department';
  projectId: string | null;
  projectName?: string;
  dept: DeptKey;
  deptName: string;
  scopeKey: string;
  scopeLabel: string;
  narrow: boolean;
  collapseChat: () => void;
}) {
  const [started, setStarted] = useState(false);
  const [notice, setNotice] = useState('');
  const latestRef = useRef({ agentKind, projectId, projectName, dept, deptName });
  latestRef.current = { agentKind, projectId, projectName, dept, deptName };

  const prepareTurn = useCallback(() => {
    const cur = latestRef.current;
    const context: Record<string, string> =
      cur.agentKind === 'project'
        ? {
            mode: cur.projectId ? 'single_project' : 'portfolio',
            projectId: cur.projectId ?? '',
            projectName: cur.projectName ?? '',
            instruction: cur.projectId
              ? `当前查看单项目「${cur.projectName}」(${cur.projectId})：普通提问只调用 read-project-diagnosis(projectId="${cur.projectId}") 简短作答；若要求生成深度评估报告，先调用 read-project-diagnosis 再调用 create-project-assessment(projectId="${cur.projectId}") 生成报告弹窗。`
              : '当前查看全盘项目组合：普通提问只调用 read-project-diagnosis 简短作答；若要求生成深度评估报告，先调用 read-project-diagnosis 再调用 create-project-assessment 生成报告弹窗。',
          }
        : {
            dept: cur.dept,
            deptName: cur.deptName,
            instruction: `当前位于「${cur.deptName}」(${cur.dept}) 工作台：普通提问只调用 read-department-diagnosis(dept="${cur.dept}") 简短作答；若要求生成深度评估报告，先调用 read-department-diagnosis(dept="${cur.dept}") 再调用 create-department-assessment(dept="${cur.dept}") 生成报告弹窗。`,
          };
    return { context, references: [] };
  }, []);

  const chat = useConversation({
    agentId: agentKind === 'project' ? 'project-analyst' : 'department-analyst',
    scenario: makeScenarioId(agentKind === 'project' ? 'lz-proj' : 'lz-dept', scopeKey),
    context: `华东智联经营看板（企企ERP统一取数，含U8已同步供应链及出入库单据）· 当前范围：${scopeLabel}`,
    prepareTurn,
  });

  useEffect(() => {
    setStarted(false);
    setNotice('');
  }, [chat.state.conversationId]);

  const starters = useMemo(
    () => (agentKind === 'project' ? getProjectStarterQuestions(projectId, projectName) : getDeptStarterQuestions(dept)),
    [agentKind, projectId, projectName, dept],
  );

  const assessEntry = useMemo(
    () => (agentKind === 'project' ? getProjectAssessmentPrompt(projectId, projectName) : getDeptAssessmentPrompt(dept, deptName)),
    [agentKind, projectId, projectName, dept, deptName],
  );

  const sendQuestion = useCallback(
    (text: string) => {
      if (!chat.state.canSend) return;
      setNotice('');
      setStarted(true);
      void chat.send({ text }).catch((err) => {
        setStarted(false);
        setNotice(err instanceof Error ? err.message : '发送失败，请重试。');
      });
    },
    [chat],
  );

  return (
    <Conversation.Root
      controller={chat}
      title="经营分析"
      style={{ height: narrow ? 'calc(100dvh - 56px)' : '100%', minHeight: 0 }}
      onTurnStarted={() => setStarted(true)}
      onError={(e) => setNotice(e.message)}
    >
      <Stack gap="none" style={{ height: '100%', minHeight: 0, backgroundColor: 'var(--background)' }}>
        <Stack direction="row" align="center" justify="between" gap="extraSmall" style={{ padding: '10px 12px', flexShrink: 0 }}>
          <Stack direction="row" align="center" gap="extraSmall" style={{ flexGrow: 1, minWidth: 0 }}>
            {narrow ? <Button variant="ghost" icon="arrow-left" iconOnly label="返回看板" onClick={collapseChat} /> : null}
            <NativeDOM label="经营分析范围" styles={styles}>
              <div className="lz-ai-head">
                <div className="lz-ai-title">经营分析</div>
                <div className="lz-ai-scope">{scopeLabel}</div>
              </div>
            </NativeDOM>
          </Stack>
          <Stack direction="row" align="center" gap="extraSmall" style={{ flexShrink: 0 }}>
            <Conversation.History label="历史对话" />
            <Conversation.NewButton label="新对话" iconOnly />
            {!narrow ? <Button variant="ghost" icon="panel-right-close" iconOnly label="收起经营分析" onClick={collapseChat} /> : null}
          </Stack>
        </Stack>

        {!started ? (
          <NativeDOM label="AI 深度评估与提问入口" styles={styles}>
            <div className="lz-ai-starters">
              <div className="lz-ai-cta-wrap">
                <button
                  type="button"
                  className="lz-ai-cta"
                  disabled={!chat.state.canSend}
                  onClick={() => {
                    setTimeout(() => sendQuestion(assessEntry.prompt), 0);
                  }}
                >
                  {assessEntry.buttonLabel}
                </button>
                <p className="lz-ai-cta-hint">{assessEntry.hint}</p>
              </div>
              <div className="lz-ai-q-label">可以从这些问题开始</div>
              <div className="lz-ai-q-list">
                {starters.questions.map((q) => (
                  <button
                    key={q}
                    type="button"
                    className="lz-ai-q-btn"
                    disabled={!chat.state.canSend}
                    onClick={() => {
                      setTimeout(() => sendQuestion(q), 0);
                    }}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </NativeDOM>
        ) : null}

        <Stack gap="none" style={{ flexGrow: 1, minHeight: 0, overflow: 'hidden' }}>
          <Conversation.Messages
            fill
            toolRenderers={TOOL_RENDERERS}
            emptyTitle="点击问题或生成深度评估报告"
            emptyDescription="也可以在下方直接提问，日常追问简短回复，深度体检生成可展开报告。"
          />
        </Stack>

        <Stack gap="small" style={{ padding: '8px 12px 12px', flexShrink: 0 }}>
          {notice ? (
            <NativeDOM label="提示" styles=".lz-err{font-size:12px;color:#e11d48;margin:0}">
              <p className="lz-err" role="alert">{notice}</p>
            </NativeDOM>
          ) : null}
          <Conversation.Status />
          <Conversation.Composer label="经营分析提问" placeholder="问当前视角数据，继续追问根因和建议…" />
        </Stack>
      </Stack>
    </Conversation.Root>
  );
}
