const speakerLine = /^([^:：]+?)\s+(\d{2,}:[0-5]\d:[0-5]\d(?:\.\d{1,3})?)\s*$/u;

/** 只整理明确的飞书发言行；没有可靠模式时保留导出原文，不推断说话人或过滤短文本。 */
export function normalizeMinuteTranscript(transcript: string): string {
  if (/^转写正文：$/mu.test(transcript) && /^.+（\d{2,}:[0-5]\d:[0-5]\d(?:\.\d{1,3})?）：/mu.test(transcript)) return transcript;
  const lines = transcript.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n');
  let output: string[] = [];
  let formatted = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const speaker = speakerLine.exec(line.trim());
    let bodyIndex = index + 1;
    if (speaker) {
      while (bodyIndex < lines.length && !lines[bodyIndex]!.trim()) bodyIndex += 1;
    }
    if (!speaker || bodyIndex >= lines.length || speakerLine.test(lines[bodyIndex]!.trim())) {
      output.push(line.replace(/[\t ]+$/u, ''));
      continue;
    }
    if (!formatted) {
      // 仅去掉正文前无内容的导出占位；已有关键词和其他信息仍保留。
      output = output.filter(line => !/^关键词\s*[:：]\s*$/u.test(line.trim()));
      while (output.length && !output.at(-1)?.trim()) output.pop();
      if (output.at(-1)?.trim() !== '转写正文：') {
        if (output.length) output.push('');
        output.push('转写正文：');
      }
    }
    output.push(`${speaker[1]!.trim()}（${speaker[2]}）：${lines[bodyIndex]!.trim()}`);
    formatted = true;
    index = bodyIndex;
  }
  return formatted ? output.join('\n').replace(/\n{3,}/g, '\n\n').trim() : transcript;
}
