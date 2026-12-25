import type { Paper } from './pageCache'

export type Direction = -1 | 1
export type Effect = 'curl' | 'slide' | 'instant'

const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n))

// The fold axis tilts towards the finger. Clip the front on one side of
// that axis and reflect the lifted part of the same sheet across it.
// Work in sheet coordinates so both directions use the same geometry.
export function drawTurn(
  ctx: CanvasRenderingContext2D,
  current: Paper,
  target: Paper | null,
  progress: number,
  direction: Direction,
  touchY: number,
  effect: Effect,
) {
  const { canvas } = ctx
  const w = canvas.width,
    h = canvas.height
  const p = clamp(progress)
  ctx.save()
  if (direction === -1) {
    ctx.translate(w, 0)
    ctx.scale(-1, 1)
  }
  const sheet = (paper: Paper | null) => {
    ctx.save()
    if (direction === -1) {
      ctx.translate(w, 0)
      ctx.scale(-1, 1)
    }
    ctx.fillStyle = '#fffefa'
    ctx.fillRect(0, 0, w, h)
    if (paper) {
      const scale = Math.min(w / paper.cssWidth, h / paper.cssHeight)
      const width = paper.cssWidth * scale,
        height = paper.cssHeight * scale
      ctx.drawImage(paper.canvas, (w - width) / 2, (h - height) / 2, width, height)
    }
    ctx.restore()
  }
  const edge = w * (1 - p)
  const intensity = Math.sin(p * Math.PI)
  if (effect === 'slide') {
    ctx.save()
    ctx.translate(edge, 0)
    sheet(target)
    ctx.restore()
    ctx.save()
    ctx.translate(edge - w, 0)
    sheet(current)
    ctx.restore()
    const shade = ctx.createLinearGradient(edge, 0, edge + w * 0.09, 0)
    shade.addColorStop(0, 'rgba(20,27,21,' + 0.2 * intensity + ')')
    shade.addColorStop(1, 'rgba(20,27,21,0)')
    ctx.fillStyle = shade
    ctx.fillRect(edge, 0, w * 0.09, h)
    ctx.restore()
    return
  }
  sheet(target)
  const angle = Math.atan((((0.5 - touchY) * 0.46 * w) / h) * intensity)
  const span = w + h
  // Rotate about the crease, retaining the transform so lighting follows it.
  const axis = () => {
    ctx.translate(edge, h / 2)
    ctx.rotate(angle)
  }
  const unaxis = () => {
    ctx.rotate(-angle)
    ctx.translate(-edge, -h / 2)
  }
  ctx.save()
  axis()
  const radius = w * (0.04 + 0.13 * intensity)
  const shadow = ctx.createLinearGradient(-2, 0, radius, 0)
  shadow.addColorStop(0, 'rgba(39,30,16,' + 0.35 * intensity + ')')
  shadow.addColorStop(0.35, 'rgba(39,30,16,' + 0.14 * intensity + ')')
  shadow.addColorStop(1, 'rgba(39,30,16,0)')
  ctx.fillStyle = shadow
  ctx.fillRect(-1, -span, radius + 1, span * 2)
  ctx.beginPath()
  ctx.rect(-span, -span, span, 2 * span)
  ctx.clip()
  unaxis()
  sheet(current)
  axis()
  ctx.scale(-1, 1)
  unaxis()
  // Thin paper lets a little mirrored ink show through. Bound the shadows
  // to the lifted sheet and fade them as the paper lies flat.
  ctx.shadowBlur = Math.min(26, radius * 0.2)
  ctx.shadowColor = 'rgba(19,22,14,' + 0.42 * intensity + ')'
  ctx.fillStyle = '#fffdf5'
  ctx.fillRect(0, 0, w, h)
  ctx.shadowBlur = 0
  ctx.shadowColor = 'transparent'
  ctx.beginPath()
  ctx.rect(0, 0, w, h)
  ctx.clip()
  ctx.globalAlpha = 0.085
  sheet(current)
  ctx.globalAlpha = 1
  axis()
  const light = ctx.createLinearGradient(0, 0, Math.max(1, Math.min(0.46 * w, w * p)), 0)
  light.addColorStop(0, 'rgba(93,74,48,.29)')
  light.addColorStop(0.06, 'rgba(129,110,81,.16)')
  light.addColorStop(0.24, 'rgba(255,255,255,.37)')
  light.addColorStop(0.53, 'rgba(239,230,208,.04)')
  light.addColorStop(1, 'rgba(115,97,71,.14)')
  ctx.fillStyle = light
  ctx.fillRect(-1, -span, 2 * span, 2 * span)
  ctx.restore()
  ctx.restore()
}

type TurnOptions = {
  stage: HTMLDivElement
  sheet: HTMLDivElement
  overlay: HTMLCanvasElement
  current: Paper
  page: number
  total: number
  zoom: number
  effect: Effect
  get: (n: number) => Promise<Paper | null>
  commit: (page: number) => void
  zoomAt: (x: number, y: number) => void
  interacted: () => void
}
type Drag = {
  id: number
  x: number
  y: number
  time: number
  width: number
  direction?: Direction
  lastX: number
  lastTime: number
  velocity: number
}

export function pageTurns(options: TurnOptions) {
  const { stage, sheet, overlay, page, total, current, zoom } = options
  let drag: Drag | null = null
  let lastTap: { x: number; y: number; time: number } | null = null
  let frame = 0,
    done = false,
    settling = false,
    committed = false
  let fraction = 0,
    finger = 0.75,
    direction: Direction = 1
  let next: Paper | null = null
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const instant = () => motion.matches || options.effect === 'instant' || zoom !== 1
  const allowed = (step: Direction) => page + step >= 1 && page + step <= total
  function paint() {
    if (done || instant()) return
    const ctx = overlay.getContext('2d', { alpha: false })
    if (!ctx) return
    drawTurn(ctx, current, next, fraction, direction, finger, options.effect)
    overlay.hidden = false
  }
  function begin(step: Direction) {
    direction = step
    next = null
    if (instant()) return
    const ratio = Math.min(
      devicePixelRatio || 1,
      1.6,
      Math.sqrt(1_500_000 / (current.cssWidth * current.cssHeight)),
      4096 / Math.max(current.cssWidth, current.cssHeight),
    )
    overlay.width = Math.max(1, Math.round(current.cssWidth * ratio))
    overlay.height = Math.max(1, Math.round(current.cssHeight * ratio))
    void options
      .get(page + step)
      .then((paper) => {
        if (done || direction !== step) return
        next = paper
        if (!overlay.hidden) paint()
      })
      .catch(() => {}) // The requested page is retried by the foreground renderer.
  }
  function finish(commit: boolean) {
    cancelAnimationFrame(frame)
    settling = true
    const from = fraction
    const end = commit ? 1 : 0
    const duration = commit ? 220 + 130 * (1 - from) : 130 + 90 * from
    const start = performance.now()
    function animate(now: number) {
      if (done) return
      const t = instant() ? 1 : clamp((now - start) / duration)
      fraction = from + (end - from) * (1 - Math.pow(1 - t, 3))
      if (!instant()) paint()
      if (t < 1) {
        frame = requestAnimationFrame(animate)
      } else if (commit) {
        committed = true
        options.commit(page + direction)
      } else {
        settling = false
        frame = 0
        overlay.hidden = true
        overlay.width = 0
        overlay.height = 0
        next = null
      }
    }
    animate(start)
  }
  const cancel = () => {
    lastTap = null
    if (drag?.direction) finish(false)
    drag = null
  }
  const down = (e: PointerEvent) => {
    if (!e.isPrimary || drag) {
      cancel()
      return
    }
    if (settling || e.button !== 0 || (window.visualViewport?.scale ?? 1) > 1.01) return
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      time: e.timeStamp,
      width: Math.min(sheet.clientWidth, stage.clientWidth),
      lastTime: e.timeStamp,
      lastX: e.clientX,
      velocity: 0,
    }
    stage.setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y
    if (!drag.direction) {
      if (Math.hypot(dx, dy) < 9) return
      lastTap = null
      const step = dx < 0 ? 1 : -1
      if (zoom !== 1 || Math.abs(dx) < Math.abs(dy) * 1.4 || !allowed(step)) {
        drag = null
        return
      }
      drag.direction = step
      options.interacted()
      begin(step)
    }
    const elapsed = e.timeStamp - drag.lastTime
    if (elapsed > 0) drag.velocity = ((drag.lastX - e.clientX) * direction) / elapsed
    drag.lastX = e.clientX
    drag.lastTime = e.timeStamp
    const box = sheet.getBoundingClientRect()
    finger = clamp((e.clientY - box.top) / Math.max(box.height, 1))
    const distance = clamp((-dx * direction) / Math.max(1, drag.width))
    fraction = options.effect === 'slide' ? distance : distance * 0.6
    if (!frame && !instant())
      frame = requestAnimationFrame(() => {
        frame = 0
        paint()
      })
  }
  const up = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return
    const d = drag
    drag = null
    if (d.direction) {
      const distance = (d.x - e.clientX) * d.direction
      const flick = distance >= 36 && e.timeStamp - d.lastTime < 90 && d.velocity > 0.52
      finish(distance >= Math.min(140, d.width * 0.22) || flick)
    } else if (e.timeStamp - d.time < 300 && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 9) {
      if (
        lastTap &&
        e.timeStamp - lastTap.time < 320 &&
        Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30
      ) {
        lastTap = null
        options.interacted()
        options.zoomAt(e.clientX, e.clientY)
      } else lastTap = { x: e.clientX, y: e.clientY, time: e.timeStamp }
    }
  }
  const interrupted = (e: PointerEvent) => {
    if (drag?.id === e.pointerId) cancel()
  }
  stage.addEventListener('pointerdown', down)
  stage.addEventListener('pointermove', move)
  stage.addEventListener('pointerup', up)
  stage.addEventListener('pointercancel', interrupted)
  stage.addEventListener('lostpointercapture', interrupted)
  window.addEventListener('blur', cancel)
  return {
    turn(step: Direction) {
      if (settling || drag || !allowed(step)) return
      fraction = 0
      finger = 0.76
      options.interacted()
      begin(step)
      finish(true)
    },
    destroy() {
      done = true
      cancelAnimationFrame(frame)
      if (!committed) overlay.hidden = true
      stage.removeEventListener('pointerdown', down)
      stage.removeEventListener('pointermove', move)
      stage.removeEventListener('pointerup', up)
      stage.removeEventListener('pointercancel', interrupted)
      stage.removeEventListener('lostpointercapture', interrupted)
      window.removeEventListener('blur', cancel)
    },
  }
}
