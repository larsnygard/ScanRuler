// SPDX-License-Identifier: AGPL-3.0-only
// End-to-end check of the CAD sketch sheet, DOM-only so it runs against
// the live build as well as the dev server: opens the CAD workspace,
// adds a sketch (a square), opens it on the sheet, draws a circle with
// the circle tool, drags one corner point of the square and watches the
// welds pull the neighbours along, presses Infer, commits with Done, and
// re-opens the sketch to read what was written back. The bar's counter
// (pieces · constraints) is the read-back — the sheet's own DOM carries
// it, so no development bridge is needed. Checks the sheet's pieces, the
// counts, and that a clean run leaves no console errors.
//
// Prereqs: a served app (npm run dev, or the live site), Chrome installed.
//   node plugins/cad/scripts/e2e-sketch-sheet.mjs
// Env: CHROME (chrome.exe path), APP_URL, SHOT_DIR.
import { check, click, drag, finish, launchApp, shotPath, sleep } from '../../../scripts/e2e-lib.mjs'

const { browser, page, consoleErrors } = await launchApp({ width: 1500, height: 950, protocolTimeout: 240_000 })

// The sheet's bar counter and the selection's highlighted handles; null
// when no sheet is on screen.
const sheet = async () =>
  page.evaluate(() => {
    const t = document.querySelector('[data-test=cad-sketch-count]')?.textContent ?? ''
    const m = t.match(/(\d+) pieces? · (\d+) constraints?/)
    if (!m) return null
    return { entities: Number(m[1]), constraints: Number(m[2]), selected: document.querySelectorAll('.cad-sk-point.on').length }
  })

await page.click('[data-test=workspace-cad]')
await page.waitForSelector('[data-test=cad-features], [data-test=cad-empty]', { timeout: 30_000 })

// A fresh sheet: add a sketch (the panel's square) and open it.
await page.waitForSelector('[data-test=cad-tool-sketch]', { timeout: 30_000 })
await click(page, '[data-test=cad-tool-sketch]')
await sleep(400)
await click(page, '[data-test=cad-sketch-edit]')
await page.waitForSelector('[data-test=cad-sketch-stage]', { timeout: 15_000 })
check((await sheet())?.entities === 4, 'the sheet opens with the square’s four lines')

// The circle tool: centre, then rim. Two clicks on the sheet's svg.
const box = await page.evaluate(() => {
  const r = document.querySelector('.cad-sketch-sheet').getBoundingClientRect()
  return { x: r.x, y: r.y, w: r.width, h: r.height }
})
await click(page, '.cad-sketch-tools .icobtn[aria-label="Circle"]')
await page.mouse.click(box.x + box.w * 0.72, box.y + box.h * 0.3)
await sleep(120)
await page.mouse.click(box.x + box.w * 0.72 + 30, box.y + box.h * 0.3)
await sleep(150)
check((await sheet())?.entities === 5, 'the circle tool put a fifth piece on the sheet')

// Select and drag a corner: pick-select tool, click a vertex handle, then
// drag it and watch the welds and axes solve the rest along.
await click(page, '.cad-sketch-tools .icobtn[aria-label="Select"]')
const handle = await page.evaluate(() => {
  const rs = [...document.querySelectorAll('.cad-sketch-sheet rect.cad-sk-point')].map((r) => {
    const b = r.getBoundingClientRect()
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  })
  return rs.reduce((a, b) => (b.y < a.y ? b : a))
})
await page.mouse.click(handle.x, handle.y)
await sleep(120)
check((await sheet())?.selected >= 1, 'clicking a handle selects a point')
await drag(page, [handle.x, handle.y], [handle.x + 40, handle.y - 25])
const after = await sheet()
check(after?.entities === 5, 'the drag leaves the piece count alone (moves a point, adds nothing)')

// Infer reads the drawing back, then Done commits it to the feature list.
await click(page, '.cad-sketch-relations .btn[title^="Read the drawing back"]')
await sleep(150)
check((await sheet())?.constraints >= 8, 'Infer put constraints on the drawing')
await page.screenshot({ path: shotPath('sketch-sheet.png') })
await click(page, '[data-test=cad-sketch-done]')
await page.waitForSelector('[data-test=cad-sketch-stage]', { hidden: true, timeout: 15_000 })
check((await sheet()) === null, 'Done left the sheet')

// Open the sketch again: the counts read back what was written.
await click(page, '[data-test=cad-sketch-edit]')
await page.waitForSelector('[data-test=cad-sketch-stage]', { timeout: 15_000 })
const read = await sheet()
check(read?.entities === 5, 'the sketch carries the five pieces Done wrote')
check((read?.constraints ?? 0) >= 8, 'the sketch carries the constraints Infer added')
await click(page, '[data-test=cad-sketch-done]')
await page.waitForSelector('[data-test=cad-sketch-stage]', { hidden: true, timeout: 15_000 })

// The part builds: the panel's status says the kernel is ready (after the
// build settles) and the sketch row offers Edit again.
const ready = await page.waitForFunction(() => (document.querySelector('[data-test=cad-status]')?.textContent ?? '').includes('ready'), { timeout: 30_000 })
check(ready !== null, 'the kernel built the part')
check((await page.evaluate(() => document.querySelectorAll('[data-test=cad-sketch-edit]').length)) >= 1, 'the sketch row offers Edit again')

await finish(browser, consoleErrors)
