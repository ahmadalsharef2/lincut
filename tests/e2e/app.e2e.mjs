// Shell e2e: Home → create project → import fixtures → add to timeline → split → back home.
// Run after `npm run build`: node tests/e2e/app.e2e.mjs
import assert from 'node:assert/strict'
import { launch, fixture } from './harness.mjs'

const { page, hook, errors, close } = await launch()
try {
  await page.getByTestId('create-project').click()
  await page.waitForFunction(() => window.__lincutTest.getScreen() === 'editor')
  const ids = await hook('importAndAdd', [fixture('clip_1080p30.mp4'), fixture('music.mp3'), fixture('photo.png')])
  assert.equal(ids.length, 3, 'three assets imported')
  let p = await hook('getProject')
  assert.ok(Object.keys(p.clips).length >= 2, 'video + image on the main track')
  const before = Object.keys(p.clips).length
  await hook('seek', 705_600_000) // 1 s
  await page.keyboard.press('Control+B')
  p = await hook('getProject')
  assert.equal(Object.keys(p.clips).length, before + 1, 'Ctrl+B split one clip')
  await page.keyboard.press('Control+Z')
  p = await hook('getProject')
  assert.equal(Object.keys(p.clips).length, before, 'undo restores')
  await page.keyboard.press('Control+Slash')
  await page.getByTestId('shortcuts-dialog').waitFor()
  await page.keyboard.press('Escape')
  await hook('goHome')
  await page.getByTestId('project-grid').waitFor()
  console.log(JSON.stringify({ ok: true, errors }, null, 2))
} finally {
  await close()
}
