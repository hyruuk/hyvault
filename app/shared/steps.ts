// Small steps inside a task: `- [ ] …` lines of its text, ticked on its page.

const BOX = /^((?:\s*>)*\s*(?:[-*+]|\d{1,9}[.)])\s+)\[([ xX])\](?=\s+\S)/;

/** Line numbers of the steps, in order. Code blocks are not steps. */
function stepLines(lines: string[]): number[] {
  const out: number[] = [];
  let fence = '';
  lines.forEach((line, i) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && !line.trim().slice(mark.length)) fence = '';
    } else if (mark) fence = mark;
    else if (BOX.test(line)) out.push(i);
  });
  return out;
}

export const countSteps = (body: string) => stepLines(body.split('\n')).length;

/** The text with its nth step ticked or not, and nothing else changed. Undefined when there is no such step. */
export function setStep(body: string, index: number, done: boolean): string | undefined {
  const lines = body.split('\n');
  const at = stepLines(lines)[index];
  if (at === undefined) return undefined;
  lines[at] = lines[at].replace(BOX, `$1[${done ? 'x' : ' '}]`);
  return lines.join('\n');
}
