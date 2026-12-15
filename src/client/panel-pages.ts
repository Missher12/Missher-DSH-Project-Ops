import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

/** Local to one open panel. An empty stack shows the category overview. */
export interface ListPage {
  /** Present only when browsing the hits of a single search. */
  callId?: string
  query: string
  index: number
}

export interface PanelNavigation {
  page: ListPage | undefined
  limit: number
  enter: (callId?: string) => void
  back: () => void
  filter: (query: string) => void
  select: (index: number, button: 'previous' | 'next') => void
}

const PAGE_SIZE = 5

export function usePanelNavigation(
  panel: RefObject<HTMLElement>, open: boolean, session: string, category: string,
): PanelNavigation {
  const [stack, setStack] = useState<ListPage[]>([])
  const [limit, setLimit] = useState(PAGE_SIZE)
  const focus = useRef<string>()
  const page = stack.at(-1)

  useLayoutEffect(() => {
    focus.current = undefined
    setStack([])
    setLimit(PAGE_SIZE)
  }, [open, session, category])

  // The portaled header panel has no scrolling ancestor. Fit real wrapped
  // rows to the available height and page them instead of clipping controls.
  useLayoutEffect(() => {
    const el = panel.current
    if (!el || !open) return
    const fit = () => {
      const rect = el.getBoundingClientRect()
      if (limit > 1 && (rect.bottom > window.innerHeight - 8 || rect.top < 0)) setLimit(limit - 1)
    }
    const resize = () => { setLimit(PAGE_SIZE) }
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    window.addEventListener('resize', resize)
    fit()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', resize)
    }
  }, [panel, open, limit, stack, category])

  useLayoutEffect(() => {
    const el = panel.current
    if (!el || focus.current === undefined) return
    const buttons = [...el.querySelectorAll<HTMLElement>('[data-po-focus]:not(:disabled)')]
    const next = buttons.find(node => node.dataset.poFocus === focus.current)
    // A native button loses focus when it becomes disabled on the last page.
    const paging = focus.current === 'next' || focus.current === 'previous'
    const fallback = paging
      ? buttons.find(node => node.dataset.poFocus === 'next' || node.dataset.poFocus === 'previous')
      : el.querySelector<HTMLElement>('[aria-pressed=true]')
    focus.current = undefined
    const target = next ?? fallback ?? el
    target.focus({ preventScroll: true })
  }, [panel, stack])

  const update = (next: ListPage) => { setStack([...stack.slice(0, -1), next]) }
  return {
    page,
    limit,
    enter(callId) {
      focus.current = 'back'
      setStack([...stack, { ...(callId === undefined ? {} : { callId }), query: '', index: 0 }])
    },
    back() {
      focus.current = page?.callId === undefined ? 'all' : 'hit-' + page.callId
      setStack(stack.slice(0, -1))
    },
    filter(query) { if (page) update({ ...page, query, index: 0 }) },
    select(index, button) {
      if (!page) return
      focus.current = button
      update({ ...page, index })
    },
  }
}

/** A slice remains valid after filtering, receiving a shorter list, or resizing. */
export function pageBounds(count: number, nav?: PanelNavigation) {
  const size = nav?.limit ?? Math.max(count, 1)
  const page = nav?.page
  const pages = Math.max(1, Math.ceil(count / size))
  const index = Math.min(Math.max(0, page?.index ?? 0), pages - 1)
  const start = index * size
  const more = !page && pages > 1
  const end = start + (more ? Math.min(3, size) : size)
  return { start, end, index, pages, more }
}
