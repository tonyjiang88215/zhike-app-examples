/** 固定打印主题只使用既有文档设计token；不影响交互宿主主题。 */
export const reportPrintCss=`
body{font-size:10.5pt;line-height:1.6}header{padding-bottom:6mm;margin-bottom:6mm;border-bottom:.4mm solid var(--doc-primary)}
header h1{font-size:24pt;line-height:1.3;font-weight:650;max-width:18em;margin:0 0 5mm;color:var(--doc-primary)}
.document-meta{font-size:9pt;line-height:1.6;color:var(--doc-muted);margin:0}
.report-contents{margin:0 0 7mm;padding:3mm 0;border-bottom:.2mm solid var(--doc-border)}
.report-contents>p{font-size:9pt;font-weight:600;margin:0 0 2mm;color:var(--doc-muted)}
.report-contents ul{display:grid;grid-template-columns:1fr 1fr;gap:1mm 6mm;list-style:none;padding:0;margin:0}
.report-contents li{font-size:9pt;line-height:1.6;margin:0}.report-contents a{color:var(--doc-text);text-decoration:none}
.report-front-matter{margin-top:3mm}.report-front-matter p{margin:1mm 0;font-size:9pt;line-height:1.5}
.report-section{margin-top:7mm}.report-section:first-child{margin-top:0}
main h2{font-size:14pt;line-height:1.5;font-weight:650;margin:0 0 3mm;color:var(--doc-primary);break-after:avoid}
main h3{font-size:11.5pt;line-height:1.5;font-weight:600;margin:5mm 0 2mm;break-after:avoid}
.report-lead{margin-bottom:5mm}.report-lead h2{font-size:11pt;color:var(--doc-muted);font-weight:500;margin-bottom:2mm}
.report-lead p{margin:1.5mm 0;font-size:9.5pt;color:var(--doc-muted)}
main p{margin:0 0 3mm;orphans:3;widows:3;break-inside:avoid}main strong{font-weight:650}main em{font-style:italic}
main ul,main ol{padding-left:6mm;margin:2mm 0 4mm}main li{padding-left:1mm;margin:1.6mm 0;break-inside:avoid}
main li::marker{color:var(--doc-primary);font-weight:600}
blockquote{border:0;border-left:.25mm solid var(--doc-primary);background:var(--doc-surface);padding:3mm 4mm;margin:4mm 0;font-size:10pt}
code{font-size:.92em;overflow-wrap:anywhere;background:var(--doc-surface);padding:.3mm 1mm}pre{white-space:pre-wrap;padding:3mm;background:var(--doc-surface);break-inside:avoid}pre code{padding:0}
table{width:100%;font-size:9.5pt;line-height:1.6;border-collapse:collapse;table-layout:fixed;margin:3mm 0 4mm}
table th:first-child,table td:first-child{width:18%}
thead{display:table-header-group}tr{break-inside:avoid}td,th{border:0;border-bottom:.2mm solid var(--doc-border);padding:2.5mm 3mm;vertical-align:top;text-align:left;overflow-wrap:anywhere}
th{font-size:9pt;font-weight:650;background:var(--doc-surface);color:var(--doc-primary)}
main p:has(+.process-figure){break-after:avoid}
.process-figure{break-inside:avoid;margin:2mm 0 4mm}.process-figure svg{display:block;width:100%;height:auto}.process-figure figcaption{font-size:8.5pt;color:var(--doc-muted);margin-top:1mm}
.document-mermaid{break-inside:avoid;margin:4mm 0;overflow:visible}.document-mermaid svg{display:block;max-width:100%;height:auto;margin-inline:auto}
footer{margin-top:8mm;padding-top:4mm;border-top:.25mm solid var(--doc-border);font-size:8.5pt;line-height:1.6}
footer h2{font-size:10pt;margin:0 0 2mm;color:var(--doc-primary)}footer ul{list-style:none;padding:0;margin:0 0 3mm}footer li{margin:1mm 0;color:var(--doc-muted)}
`;
