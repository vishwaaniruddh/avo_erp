import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { api } from '@/api/client'
import { telemetryApi } from '@/api/services'

interface QueuedTelemetryEvent {
  session_id: string
  event_type: 'SCREEN_VIEW' | 'SCREEN_EXIT' | 'UI_CLICK' | 'DOWNLOAD_TRIGGER'
  route_path: string
  element_label?: string
  element_tag?: string
  track_key?: string
  viewport?: string
  dwell_ms?: number
  meta?: Record<string, any>
}

const SESSION_KEY = 'avo_telemetry_sid'

function getSessionId(): string {
  try {
    let sid = sessionStorage.getItem(SESSION_KEY)
    if (!sid) {
      sid = `sid_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
      sessionStorage.setItem(SESSION_KEY, sid)
    }
    return sid
  } catch {
    return 'sid_mem'
  }
}

const queue: QueuedTelemetryEvent[] = []
let flushTimer: number | null = null

async function flushQueue(useKeepalive = false) {
  if (queue.length === 0) return
  const token = localStorage.getItem('avo_token')
  if (!token) {
    queue.length = 0
    return
  }

  const batch = queue.splice(0, 20)
  if (useKeepalive && typeof fetch === 'function') {
    try {
      await fetch('/api/telemetry/events', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ events: batch }),
        keepalive: true,
      })
    } catch {
      // ignore unload network errors
    }
    return
  }

  try {
    await api.post('/telemetry/events', { events: batch })
  } catch {
    // non-fatal observability failure
  }
}

function scheduleFlush() {
  if (queue.length >= 20) {
    void flushQueue(false)
    return
  }
  if (flushTimer !== null) return
  flushTimer = window.setTimeout(() => {
    flushTimer = null
    void flushQueue(false)
  }, 4000)
}

export function enqueueUiEvent(ev: Omit<QueuedTelemetryEvent, 'session_id' | 'viewport'>) {
  queue.push({
    ...ev,
    session_id: getSessionId(),
    viewport: `${window.innerWidth}x${window.innerHeight}`,
  })
  scheduleFlush()
}

export function trackDownload(payload: {
  source_screen: string
  download_type: string
  reference_code?: string
  filename: string
  file_format: string
  row_or_byte_count: number
  filters?: Record<string, any>
}) {
  void telemetryApi.recordDownload(payload).catch(() => {})
}

function extractElementLabel(el: HTMLElement): string {
  const explicit =
    el.getAttribute('data-track-label') ||
    el.getAttribute('aria-label') ||
    el.getAttribute('title') ||
    el.textContent ||
    ''
  return explicit.replace(/\s+/g, ' ').trim().slice(0, 140) || el.tagName.toLowerCase()
}

/**
 * Mounts once inside DashboardLayout:
 * - Tracks every React Router screen transition + dwell time
 * - Passively captures discrete UI clicks on buttons, links, tabs, summary, [data-track]
 * - Captures declarative <a download> triggers automatically
 */
export function useTelemetryMonitor(enabled: boolean) {
  const location = useLocation()
  const routeEnteredAtRef = useRef<number>(Date.now())
  const prevRouteRef = useRef<string | null>(null)

  useEffect(() => {
    if (!enabled) return
    const currentRoute = `${location.pathname}${location.search}`

    if (prevRouteRef.current && prevRouteRef.current !== currentRoute) {
      const dwellMs = Math.max(0, Date.now() - routeEnteredAtRef.current)
      enqueueUiEvent({
        event_type: 'SCREEN_EXIT',
        route_path: prevRouteRef.current,
        dwell_ms: dwellMs,
      })
    }

    prevRouteRef.current = currentRoute
    routeEnteredAtRef.current = Date.now()
    enqueueUiEvent({
      event_type: 'SCREEN_VIEW',
      route_path: currentRoute,
      element_label: document.title || currentRoute,
    })
  }, [enabled, location.pathname, location.search])

  useEffect(() => {
    if (!enabled) return

    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (!target) return
      const interactive = target.closest(
        'button, a, [role="tab"], [role="button"], [data-track], summary'
      ) as HTMLElement | null
      if (!interactive) return

      const currentRoute = `${window.location.pathname}${window.location.search}`
      const anchor = interactive.tagName === 'A' ? (interactive as HTMLAnchorElement) : null
      const downloadAttr = anchor?.getAttribute('download')

      if (anchor && downloadAttr !== null) {
        trackDownload({
          source_screen: currentRoute,
          download_type: 'ANCHOR_DOWNLOAD',
          filename: downloadAttr || anchor.href.split('/').pop() || 'download',
          file_format: (downloadAttr || anchor.href).split('.').pop()?.toUpperCase() || 'FILE',
          row_or_byte_count: 1,
        })
      }

      enqueueUiEvent({
        event_type: 'UI_CLICK',
        route_path: currentRoute,
        element_label: extractElementLabel(interactive),
        element_tag: interactive.tagName.toLowerCase(),
        track_key: interactive.getAttribute('data-track') || undefined,
      })
    }

    const onUnload = () => {
      if (prevRouteRef.current) {
        enqueueUiEvent({
          event_type: 'SCREEN_EXIT',
          route_path: prevRouteRef.current,
          dwell_ms: Math.max(0, Date.now() - routeEnteredAtRef.current),
        })
      }
      void flushQueue(true)
    }

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void flushQueue(true)
      }
    }

    document.addEventListener('click', onClick, { capture: true, passive: true })
    window.addEventListener('pagehide', onUnload)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      document.removeEventListener('click', onClick, { capture: true })
      window.removeEventListener('pagehide', onUnload)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled])
}
