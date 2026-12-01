/** 非轻量工具结果只给摘要和详情入口，完整内容仍在原审阅区。 */
export const quoteSuggestionStyles = `
:host{display:block;min-width:0;color:var(--foreground);font:14px/1.6 var(--font-sans)}
*{box-sizing:border-box}
.quote-result{display:flex;flex-direction:column;gap:8px;padding:14px 16px;border:1px solid var(--border);border-radius:var(--radius);background:var(--popover);overflow-wrap:anywhere}
.quote-result>strong{font-size:15px;font-weight:600}
.quote-result p{margin:0}
.quote-result>p{color:var(--muted-foreground)}
.quote-result .result-amount{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap;color:var(--foreground)}
.result-amount strong{font-size:16px;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
.quote-result .result-attention,.quote-result .result-status{color:var(--foreground)}
.quote-result button{align-self:flex-start;cursor:pointer;font:inherit;border:0;background:transparent;color:var(--foreground);padding:4px 0;min-height:28px;font-size:13px;line-height:18px;text-decoration:none;text-underline-offset:4px}
.quote-result button:hover:not(:disabled){text-decoration:underline}
.quote-result button:disabled{cursor:default;opacity:.5}
.quote-result button:focus-visible{outline:2px solid var(--ring);outline-offset:3px}
::selection{background:var(--secondary)}
`;
