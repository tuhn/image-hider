// SPEC 8 performance check on a generated 5,000-element page (PLAN C Phase 4, D "Performance").
// Measured with a CDP trace of the renderer: for every main-thread task that runs extension code, the time spent
// in extension code (script evaluation and function calls from chrome-extension://<id>/, including the style
// recalcs and layout they force). The maximum per task is "main thread blocking per chunk". "Full apply" is the
// wall time from the first to the last extension task. Numbers are printed and attached as annotations.
import { test, expect, fixtureUrl, gotoShown, turnOn } from './helpers.js';

const URL_ = fixtureUrl('a.test', 'perf.html');
const CARDS = 500; // 10 elements each

/** 5,000 elements in body: per card 2 <img>, 3 url() backgrounds (one on a <span>), 1 ::before, 1 gradient, 3 text. */
function perfHtml() {
  const card = (i) =>
    `<div class="card"><img src="assets/checker.png" width="40" height="30" alt=""><div class="bg"></div>` +
    `<div class="pb"></div><div class="gr"></div><p>card ${i} <span class="bg"></span><a href="#">link</a></p>` +
    `<img src="assets/green.png" width="40" height="30" alt=""><div class="bg"></div></div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>perf</title><style>
body{margin:0;font:12px system-ui}.card{display:inline-block;width:120px;margin:2px;vertical-align:top}
.bg{width:40px;height:20px;background:url("assets/bg.png") center/cover}span.bg{display:inline-block}
.pb{position:relative;width:40px;height:20px}.pb::before{content:"";position:absolute;inset:0;background:url("assets/pseudo.png")}
.gr{width:40px;height:10px;background:linear-gradient(red,blue)}img{display:block}
</style></head><body>${Array.from({ length: CARDS }, (_, i) => card(i)).join('')}</body></html>`;
}

async function startTrace(session) {
  const events = [];
  const onData = (e) => events.push(...e.value);
  session.on('Tracing.dataCollected', onData);
  await session.send('Tracing.start', {
    transferMode: 'ReportEvents',
    traceConfig: {
      includedCategories: ['toplevel', 'devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8.execute', 'blink.user_timing'],
    },
  });
  return async () => {
    const done = new Promise((r) => session.once('Tracing.tracingComplete', r));
    await session.send('Tracing.end');
    await done;
    session.off('Tracing.dataCollected', onData);
    return events;
  };
}

const round = (x) => Math.round(x * 10) / 10;

/** Per-task extension time from trace events (µs in, ms out). */
function analyse(events, extensionId) {
  const prefix = `chrome-extension://${extensionId}/`;
  const ext = events.filter((e) => e.ph === 'X' && typeof e.args?.data?.url === 'string' && e.args.data.url.startsWith(prefix));
  const tasks = events.filter((e) => e.ph === 'X' && (e.name === 'RunTask' || e.name === 'ThreadControllerImpl::RunTask'));
  const perTask = new Map();
  for (const e of ext) {
    const task = tasks.find((t) => t.pid === e.pid && t.tid === e.tid && t.ts <= e.ts && t.ts + t.dur >= e.ts + e.dur);
    if (!task) continue;
    if (!perTask.has(task)) perTask.set(task, []);
    perTask.get(task).push([e.ts, e.ts + e.dur]);
  }
  const rows = [...perTask].map(([task, intervals]) => {
    intervals.sort((a, b) => a[0] - b[0]);
    let busy = 0;
    let end = -Infinity;
    for (const [s, f] of intervals) {
      if (f <= end) continue;
      busy += f - Math.max(s, end);
      end = f;
    }
    return { start: task.ts, end: task.ts + task.dur, task: task.dur, ext: busy };
  });
  rows.sort((a, b) => a.start - b.start);
  const dcl = events.find((e) => e.name === 'MarkDOMContent');
  return {
    tasks: rows.length,
    maxExtPerTaskMs: round(Math.max(0, ...rows.map((r) => r.ext)) / 1000),
    maxTaskMs: round(Math.max(0, ...rows.map((r) => r.task)) / 1000),
    totalExtMs: round(rows.reduce((a, r) => a + r.ext, 0) / 1000),
    spanMs: rows.length ? round((rows.at(-1).end - rows[0].start) / 1000) : 0,
    lastAfterDclMs: dcl && rows.length ? round((rows.at(-1).end - dcl.ts) / 1000) : null,
    longTasksOver50: rows.filter((r) => r.ext > 50_000).length,
  };
}

function report(name, data) {
  console.log(`[perf] ${name} ${JSON.stringify(data)}`);
  test.info().annotations.push({ type: 'perf', description: `${name} ${JSON.stringify(data)}` });
}

function markCounts(page) {
  return page.evaluate(() => ({
    elements: document.body.querySelectorAll('*').length,
    bg: document.querySelectorAll('[data-ih-bg]').length,
    before: document.querySelectorAll('[data-ih-bg-before]').length,
  }));
}

const EXPECTED_MARKS = { elements: CARDS * 10, bg: CARDS * 3, before: CARDS };

test('SPEC 8: apply on 5,000 elements, under 50 ms per chunk and under 500 ms in total', async ({
  context,
  page,
  hider,
  extensionId,
}) => {
  test.setTimeout(60_000);
  await context.route(URL_, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: perfHtml() }));
  await page.setViewportSize({ width: 1280, height: 720 });
  await gotoShown(page, hider, URL_);
  await page.waitForLoadState('load');
  await page.waitForTimeout(500);
  const session = await context.newCDPSession(page);

  // 1. Click on a loaded page: injection, apply, full scan.
  let stop = await startTrace(session);
  await turnOn(page, hider);
  await expect.poll(() => markCounts(page)).toEqual(EXPECTED_MARKS);
  await page.waitForTimeout(1000);
  const click = analyse(await stop(), extensionId);
  report('click', click);

  // 2. Reload while hidden: registered document_start script, scan from DOMContentLoaded, rescan on window load.
  stop = await startTrace(session);
  await page.reload({ waitUntil: 'load' });
  await expect.poll(() => markCounts(page)).toEqual(EXPECTED_MARKS);
  await page.waitForTimeout(1000);
  const reload = analyse(await stop(), extensionId);
  report('reload', reload);

  expect(click.tasks, 'trace attributed tasks to the extension').toBeGreaterThan(0);
  expect(reload.tasks).toBeGreaterThan(0);
  expect(click.maxExtPerTaskMs).toBeLessThan(50);
  expect(reload.maxExtPerTaskMs).toBeLessThan(50);
  expect(click.spanMs).toBeLessThan(500);
});
