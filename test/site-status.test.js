import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (path) => readFileSync(join(import.meta.dir, '..', path), 'utf8');

function expectBalancedHtml(html) {
  const voidTags = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
  const stack = [];
  for (const [token] of html.matchAll(/<!doctype\s[^>]*>|<!--[\s\S]*?-->|<\/?[a-z][^>]*>/gi)) {
    if (/^<!(?:doctype|--)/i.test(token)) continue;
    const match = token.match(/^<(\/?)([a-z][\w-]*)/i);
    if (!match) continue;
    const [, closing, rawName] = match;
    const name = rawName.toLowerCase();
    if (closing) {
      if (stack.pop() !== name) throw new Error(`Unexpected closing tag: ${token}`);
    } else if (!voidTags.has(name) && !token.endsWith('/>')) stack.push(name);
  }
  if (stack.length) throw new Error(`Unclosed tags: ${stack.join(', ')}`);
}

test('the public homepage has balanced HTML tags', () => {
  const html = read('site/index.html');
  expectBalancedHtml(html);
  expect(() => expectBalancedHtml(html.replace('</main>', '</ul></main>'))).toThrow('Unexpected closing tag: </ul>');
});

test('the public homepage leads with category status instead of an issue or candidate subset', () => {
  const html = read('site/index.html');
  expect(html).toContain('项目完成状态：部分完成');
  expect(html).toContain('./official-coverage/index.html');
  expect(html).toContain('没有任何类别的第三方完整结论');
  expect(html).toContain('28 条受发布版公开 API 限制');
  expect(html.indexOf('id="official-coverage"')).toBeLessThan(html.indexOf('aria-labelledby="filters-heading"'));
  expect(html).not.toContain('issues/37');
  expect(read('site/candidate-overview.js')).toContain('不是官方类别通过率');
  const app = read('site/app.js');
  expect(app).toContain('formatFullCoverageNotice(report.summary, report.reference)');
  expect(app).not.toContain('官方实例总数尚未核实');
});

test('README and STATUS share the current model without reviving superseded coverage claims', () => {
  const readme = read('README.md');
  const status = read('docs/STATUS.md');
  for (const text of [readme, status]) {
    expect(text).toContain('https://johnhax.net/tsc-compa/official-coverage/');
    expect(text).toContain('整体：部分完成');
    expect(text).toContain('未开始／部分完成／已完成');
    expect(text).toContain('13,603／13,728');
    expect(text).toContain('发布版公开 API');
  }
  expect(readme).not.toContain('9,212 条（64.2%）');
  expect(readme).not.toContain('28/28 通过、0 多报错误、100% 覆盖率');
  expect(status).toContain('第三方类别结论还缺什么');
  expect(status).toContain('逐案对账到所选官方类别的清单');
  expect(read('docs/README.md')).toContain('Issue 用于任务跟踪，不作为状态首页');
});

test('checker guidance preserves manual official option negotiation without overstating its verdict', () => {
  const checkers = read('docs/CHECKERS.md');
  expect(checkers).toContain('手动 `mode=official` 可按实现声明的选项支持范围逐案比较');
  expect(checkers).toContain('未协商成功的旧实现仍不产生结论');
  expect(checkers).toContain('任务不启用兼容性门禁');
  expect(checkers).toContain('7 个第三方条目、6 个第三方实现家族');
  expect(checkers).toContain('共 **7 个家族**');
  expect(checkers).toContain('公开评测仍有 **6 个候选配置、5 个家族**');
  expect(checkers).toContain('| `ts-checker` |');
  expect(checkers).toContain('binary-zig-checker-d2ab431-linux-x64');
  expect(checkers).not.toContain('不支持按用例切换编译选项');
});
