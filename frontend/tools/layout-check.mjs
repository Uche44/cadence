/**
 * Real-layout checks against the built app.
 *
 * jsdom has no layout engine, so it cannot answer "is this tap target 48px?" or
 * "does anything scroll sideways at 320px?". This drives the real Chromium and
 * measures the browser's own numbers.
 *
 * Run after `npm run build`.
 */

import { createServer } from 'node:http'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { readFileSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium } from 'playwright-core'

const WIDTHS = [320, 390, 430]
// The app is gated now, so the two states are checked separately.
const SIGNED_OUT_PATHS = ['/', '/signup', '/login']
const SIGNED_IN_PATHS = ['/today', '/design', '/stop']

// A complete setup so the signed-in screens render their real content rather
// than a "could not load your setup" error. The stop state is switched on only
// for `/stop`; every other signed-in screen must see an open day.
const ONBOARDING = {
  completed_step: 4,
  resume_step: 4,
  completed: true,
  profile: {
    conditions: [],
    interests: ['Music & dancing', 'Walking in nature', 'Gardening'],
    equipment: ['bodyweight'],
    wake_minute: 390,
    bed_minute: 1335,
    doctor_clearance: false,
    emergency_contact_name: 'David Jenkins',
    emergency_contact_phone: '(555) 019-2834',
    emergency_contact_relationship: 'Spouse',
  },
  rules: {
    pack_ids: ['baseline'],
    max_intensity: 'moderate',
    max_block_minutes: 30,
    min_block_minutes: 5,
    max_daily_minutes: 60,
    blocked_tags: [],
    red_flags: [
      'Chest pain or pressure',
      'Sudden dizziness or lightheadedness',
      'Shortness of breath that does not ease at rest',
      'Severe nausea or irregular pulse',
    ],
    sources: ['WHO 2020 Guidelines on physical activity and sedentary behaviour'],
    guidance: [],
    requires_doctor_clearance: false,
    is_conservative: false,
    notices: [],
    fingerprint: 'baseline-fingerprint',
  },
  eligible_exercises: [],
  consent: {
    version: '2026-11',
    accepted: true,
    accepted_at: '2026-11-26T09:00:00Z',
  },
  planning: { ready: true, blocked_reason: null, message: null },
  options: { conditions: [], interests: [], equipment: [] },
}

const STOP_ACTIVE = {
  date: '2026-11-28',
  active: true,
  rested: false,
  stopped_at: '2026-11-28T09:00:00Z',
  rested_at: null,
  checkin_id: 'checkin-1',
  red_flag_symptoms: ONBOARDING.rules.red_flags,
  matched: ['chest pain, pressure or tightness'],
  guidance:
    'Stop for today. If these symptoms are severe, or do not settle within a few minutes, seek medical help.',
  emergency_contact: {
    name: 'David Jenkins',
    relationship: 'Spouse',
    phone: '(555) 019-2834',
    tel: 'tel:5550192834',
  },
  emergency_guidance:
    'Call David Jenkins now. If you cannot reach them, call your local emergency services.',
  notes: [
    {
      id: 'note-1',
      note: 'Reported red flags: chest pain, pressure or tightness',
      recorded_at: '2026-11-28T09:00:00Z',
    },
  ],
}

const STOP_INACTIVE = {
  ...STOP_ACTIVE,
  active: false,
  stopped_at: null,
  checkin_id: null,
  matched: [],
  notes: [],
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
}

function startServer(root) {
  let signedIn = false
  let stopped = false
  const sendJson = (response, body, status = 200) => {
    response.writeHead(status, { 'content-type': 'application/json' })
    response.end(JSON.stringify(body))
  }

  const server = createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)

    if (pathname === '/api/auth/me') {
      sendJson(
        response,
        signedIn
          ? { id: 'u1', email: 'ada@example.com', display_name: 'Ada Lovelace' }
          : { detail: 'Sign in to continue.' },
        signedIn ? 200 : 401,
      )
      return
    }

    // The app probes the API on load; answer honestly so screenshots are not
    // dominated by an offline banner that has nothing to do with layout.
    if (pathname === '/api/health') {
      sendJson(response, { status: 'ok', version: '0.1.0', server_time: 'now' })
      return
    }

    if (pathname === '/api/onboarding') {
      sendJson(response, ONBOARDING)
      return
    }

    if (pathname === '/api/stop') {
      sendJson(response, stopped ? STOP_ACTIVE : STOP_INACTIVE)
      return
    }

    const resolved = normalize(join(root, pathname))
    const isFile = existsSync(resolved) && statSync(resolved).isFile()
    const filePath = isFile ? resolved : join(root, 'index.html')

    if (!existsSync(filePath)) {
      response.writeHead(404)
      response.end('not found')
      return
    }

    response.writeHead(200, {
      'content-type': MIME_TYPES[extname(filePath)] ?? 'application/octet-stream',
    })
    response.end(readFileSync(filePath))
  })

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${address.port}`,
        setSignedIn: (value) => {
          signedIn = value
        },
        setStopped: (value) => {
          stopped = value
        },
      })
    })
  })
}

async function measure(page, width, path) {
  return page.evaluate(
    ({ width, path }) => {
      const problems = []
      const viewportWidth = window.innerWidth

      if (document.documentElement.scrollWidth > viewportWidth + 1) {
        problems.push(
          `${path} at ${width}px scrolls horizontally (${document.documentElement.scrollWidth}px wide)`,
        )
      }

      const interactiveSelector =
        'a[href]:not([href^="#"]), button:not([disabled]), input:not([disabled]), [role="switch"]'
      for (const element of document.querySelectorAll(interactiveSelector)) {
        const rect = element.getBoundingClientRect()
        if (rect.width === 0 && rect.height === 0) continue
        const label =
          element.textContent?.trim().slice(0, 24) ||
          element.getAttribute('aria-label') ||
          element.tagName.toLowerCase()
        if (rect.height < 48) {
          problems.push(
            `${path} at ${width}px: "${label}" is ${Math.round(rect.height)}px tall, needs 48px`,
          )
        }
        if (rect.width < 48) {
          problems.push(
            `${path} at ${width}px: "${label}" is ${Math.round(rect.width)}px wide, needs 48px`,
          )
        }
      }

      for (const heading of document.querySelectorAll('h1, h2, h3')) {
        if (heading.scrollWidth > heading.clientWidth + 1) {
          problems.push(
            `${path} at ${width}px: heading "${heading.textContent?.trim().slice(0, 24)}" is clipped`,
          )
        }
      }

      const bodyFont = getComputedStyle(document.body).fontFamily
      if (!bodyFont.includes('Nunito')) {
        problems.push(`${path} at ${width}px: body font is "${bodyFont}", not Nunito`)
      }

      return { problems, title: document.title }
    },
    { width, path },
  )
}

const invokedDirectly =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]

if (invokedDirectly) {
  const frontendRoot = fileURLToPath(new URL('..', import.meta.url))
  const dist = join(frontendRoot, 'dist')

  if (!existsSync(join(dist, 'index.html'))) {
    console.error('No build found. Run: npm run build')
    process.exit(1)
  }

  const screenshotsDir = join(frontendRoot, '..', 'screenshots')
  mkdirSync(screenshotsDir, { recursive: true })

  const { server, baseUrl, setSignedIn, setStopped } = await startServer(dist)
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
    args: ['--no-sandbox'],
  })

  const problems = []

  try {
    for (const width of WIDTHS) {
      const page = await browser.newPage({
        viewport: { width, height: 900 },
        deviceScaleFactor: 2,
      })

      for (const [paths, authenticated] of [
        [SIGNED_OUT_PATHS, false],
        [SIGNED_IN_PATHS, true],
      ]) {
        setSignedIn(authenticated)

        for (const path of paths) {
          setStopped(authenticated && path === '/stop')
          await page.goto(`${baseUrl}${path}`, { waitUntil: 'networkidle' })
          const result = await measure(page, width, path)
          problems.push(...result.problems)

          const slug = path === '/' ? 'welcome' : path.replace(/\//g, '-').replace(/^-/, '')
          await page.screenshot({
            path: join(screenshotsDir, `m10-${width}-${slug}.png`),
            fullPage: true,
          })
        }
      }

      await page.close()
    }

    setSignedIn(true)
    setStopped(false)
    const navPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
    await navPage.goto(`${baseUrl}/today`, { waitUntil: 'networkidle' })
    const navState = await navPage.evaluate(() => {
      const nav = document.querySelector('nav[aria-label="Primary"]')
      const active = nav?.querySelector('a[aria-current="page"]') ?? null
      return {
        present: nav !== null,
        items: nav?.querySelectorAll('a').length ?? 0,
        activeLabel: active?.textContent?.trim() ?? null,
      }
    })
    await navPage.close()

    if (!navState.present) problems.push('bottom navigation is missing on /today')
    if (navState.items !== 4)
      problems.push(`bottom navigation has ${navState.items} items, expected 4`)
    if (navState.activeLabel !== 'Today') {
      problems.push(`bottom navigation active item is "${navState.activeLabel}", expected Today`)
    }
  } finally {
    await browser.close()
    server.close()
  }

  if (problems.length > 0) {
    console.error('Layout check failed:')
    for (const problem of problems) {
      console.error(`  - ${problem}`)
    }
    process.exit(1)
  }

  console.log(`Layout check passed at ${WIDTHS.join(', ')}px. Screenshots in screenshots/.`)
}
