/**
 * Stateful half of the Project Ops header action.
 *
 * Owns what the presentational tree must not: the bounded read of the session
 * workspace, opening and dismissal, and keyboard traversal between the trigger
 * and the panel. The panel is portaled to the document body because the session
 * header is a clipping column that the right sidebar borders or overlaps, so an
 * in-place popover is cut off or covered there; CSS anchor positioning follows
 * the trigger without a JavaScript geometry hook.
 */
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { useDismissOnOutsidePointer } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import { ProjectOpsPanel, ProjectOpsTrigger, type PanelAvailability } from './ProjectOpsPanel.tsx'
import { FileError, type FileOutcome } from './file-errors.ts'
import { RevealError, type RevealOutcome } from './reveal.ts'
import { beginRead, failRead, readFor, type SessionRead } from './session-read.ts'
import { usePanelNavigation } from './panel-pages.ts'
import { styles } from './styles.ts'
import type { TaskListResult } from './task-view.ts'
import type { FilesResult, PanelCategory } from '../delivered-files.ts'
import type { SearchResult } from '../search-history.ts'

/** Registration-side business face: one bounded read and the native preview opener. */
export interface Face {
  /**
   * Optional native capabilities observed on this Host, evaluated per render so
   * a service that appears later is picked up without reloading the plugin.
   */
  surface: () => { list: boolean; preview: boolean }
  /** Read this session's `docs/tasks` listing, abortable by the caller. */
  list: (signal: AbortSignal) => Promise<TaskListResult>
  /** Open one document in the native right-sidebar file preview. */
  open: (task: string, file: 'PLAN.md' | 'READY.md') => void
  files: (signal: AbortSignal) => Promise<FilesResult>
  /** Read this session's native search history. */
  search: (signal: AbortSignal) => Promise<SearchResult>
  watchFiles: (changed: () => void) => () => void
  openFile: (path: string, signal: AbortSignal) => Promise<void>
  /** Reveal one delivered file in the Host desktop's file manager. */
  revealFile: (path: string, signal: AbortSignal) => Promise<void>
}

/** Full props of the session-header action. */
export type ProjectOpsActionProps = PropsRuntime<'conversation.session.header.actions'> & PropsLocale<'projectOps'> & Face

/** Keyboard-reachable controls inside the panel, in document order. */
const FOCUSABLE = 'button:not(:disabled):not([tabindex="-1"]), input:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'

/** Keep the last success for this session only, and abort superseded reads. */
function useSessionRead<T>(
  sessionId: string, active: boolean, read: (signal: AbortSignal) => Promise<T>, reload: number,
  { available = true, category, fileReload }: { available?: boolean; category?: PanelCategory; fileReload?: number },
) {
  const [data, setData] = useState<SessionRead<T>>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!active) return
    if (!available) {
      setData({ sessionId })
      setBusy(false)
      return
    }
    const controller = new AbortController()
    setBusy(true)
    setData(previous => beginRead(previous, sessionId))
    void read(controller.signal).then(
      value => { if (!controller.signal.aborted) { setData({ sessionId, result: value }); setBusy(false) } },
      (reason: unknown) => {
        if (controller.signal.aborted) return
        setData(previous => failRead(previous, sessionId, reason instanceof Error ? reason.message : String(reason)))
        setBusy(false)
      },
    )
    return () => { controller.abort() }
  }, [active, available, sessionId, read, reload, category, fileReload])
  return { ...readFor(data, sessionId), busy: active && busy }
}

/**
 * Render the header action.
 * @param props - locale seat, session id, and the injected read/preview face.
 * @returns the trigger plus, while open, the portaled panel.
 */
export function ProjectOpsAction({ t, surface, list, open, files, search, watchFiles, openFile, revealFile, sessionId }: ProjectOpsActionProps) {
  const [expanded, setExpanded] = useState(false)
  const [reload, setReload] = useState(0)
  const [category, setCategory] = useState<PanelCategory>('all')
  const [fileReload, setFileReload] = useState(0)
  const [openingFile, setOpeningFile] = useState<string>()
  const [openError, setOpenError] = useState<{ path: string; outcome: FileOutcome; message: string }>()
  const [revealing, setRevealing] = useState<string>()
  const [revealError, setRevealError] = useState<{ path: string; outcome: RevealOutcome; message: string }>()
  const fileOpenController = useRef<AbortController>()
  const revealController = useRef<AbortController>()
  // Observed per render: a Host that adds or drops an optional service changes
  // only the affected half of the panel, never the plugin's activation.
  const availability: PanelAvailability = surface()
  const canList = availability.list
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const navigation = usePanelNavigation(panelRef, expanded, sessionId, category)
  // Unique dashed-ident per mounted action; the trigger carries it as its
  // `anchor-name` and the portaled panel as its `position-anchor`.
  const anchorName = `--po-anchor-${useId().replace(/[^A-Za-z0-9_-]/gu, '')}`
  const anchorStyle = { '--po-anchor-name': anchorName } as CSSProperties

  const { result, error, busy } = useSessionRead(sessionId, expanded, list, reload, { available: canList })

  useEffect(() => {
    if (!expanded) return
    // Coalesce bursts, but never debounce indefinitely during a long run.
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = watchFiles(() => {
      timer ??= setTimeout(() => { timer = undefined; setFileReload(value => value + 1) }, 32)
    })
    return () => { clearTimeout(timer); stop() }
  }, [expanded, sessionId, watchFiles])

  // Only the visible tab fetches a projection. Changing tabs still refreshes
  // hosts which do not expose subscription notifications.
  const { result: fileResult, error: fileError, busy: fileBusy } = useSessionRead(
    sessionId, expanded && category !== 'search', files, reload, { category, fileReload },
  )
  const { result: searchResult, error: searchError, busy: searchBusy } = useSessionRead(
    sessionId, expanded && category === 'search', search, reload, { category, fileReload },
  )

  useEffect(() => {
    setOpeningFile(undefined)
    setOpenError(undefined)
    setRevealing(undefined)
    setRevealError(undefined)
    return () => {
      fileOpenController.current?.abort()
      revealController.current?.abort()
      fileOpenController.current = undefined
      revealController.current = undefined
    }
  }, [expanded, sessionId])

  useDismissOnOutsidePointer(rootRef, expanded, setExpanded, panelRef)

  // Every close path returns focus to the trigger: the panel holds the focus
  // when it unmounts, so without this the keyboard would land on the body.
  const close = useCallback(() => {
    setExpanded(false)
    triggerRef.current?.focus()
  }, [])

  const openDocument = useCallback((task: string, file: 'PLAN.md' | 'READY.md') => {
    open(task, file)
    setExpanded(false)
    triggerRef.current?.focus()
  }, [open])

  const openDeliveredFile = useCallback((path: string) => {
    fileOpenController.current?.abort()
    const controller = new AbortController()
    fileOpenController.current = controller
    setOpeningFile(path)
    setOpenError(undefined)
    void openFile(path, controller.signal).then(() => {
      if (!controller.signal.aborted) close()
    }, reason => {
      if (controller.signal.aborted) return
      setOpenError({
        path,
        outcome: reason instanceof FileError ? reason.outcome : 'failed',
        message: reason instanceof Error ? reason.message : String(reason),
      })
    }).finally(() => { if (!controller.signal.aborted) setOpeningFile(undefined) })
  }, [openFile, close])

  const revealDeliveredFile = useCallback((path: string) => {
    revealController.current?.abort()
    const controller = new AbortController()
    revealController.current = controller
    setRevealing(path)
    setRevealError(undefined)
    void revealFile(path, controller.signal).then(() => {
      if (!controller.signal.aborted) setRevealing(undefined)
    }, reason => {
      if (controller.signal.aborted) return
      setRevealing(undefined)
      setRevealError({
        path,
        outcome: reason instanceof RevealError ? reason.outcome : 'failed',
        message: reason instanceof Error ? reason.message : String(reason),
      })
    })
  }, [revealFile])

  // The portaled panel sits at the end of the document, so Tab is bridged to
  // keep the in-place order: the trigger leads into the panel, and leaving
  // either end returns to the trigger.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!expanded) return
    const trigger = triggerRef.current
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (navigation.page) navigation.back()
      else close()
      return
    }
    const panel = panelRef.current
    /* v8 ignore next -- both refs are attached while the open panel renders. */
    if (event.key !== 'Tab' || trigger === null || panel === null) return
    const focusable = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)]
    if (event.target === trigger) {
      if (event.shiftKey) return
      event.preventDefault()
      focusable[0]?.focus()
    } else if (event.shiftKey ? event.target === focusable[0] : event.target === focusable.at(-1)) {
      event.preventDefault()
      trigger.focus()
    }
  }

  return (
    <div ref={rootRef} onKeyDown={onKeyDown} className={styles.root} style={anchorStyle}>
      <ProjectOpsTrigger
        t={t}
        open={expanded}
        count={result === undefined && fileResult === undefined ? undefined : (result?.tasks.length ?? 0) + (fileResult?.files.length ?? 0)}
        triggerRef={triggerRef}
        onToggle={() => { setExpanded(value => !value) }}
      />
      {expanded
        ? createPortal(
          <ProjectOpsPanel
            t={t}
            open
            anchorName={anchorName}
            panelRef={panelRef}
            navigation={navigation}
            result={result}
            error={error}
            busy={busy}
            availability={availability}
            onRefresh={() => { setReload(value => value + 1) }}
            onClose={close}
            onOpen={openDocument}
            category={category}
            onCategory={setCategory}
            files={fileResult}
            fileError={fileError}
            fileBusy={fileBusy}
            openingFile={openingFile}
            openError={openError}
            onOpenFile={openDeliveredFile}
            revealing={revealing}
            revealError={revealError}
            onRevealFile={revealDeliveredFile}
            searches={searchResult}
            searchError={searchError}
            searchBusy={searchBusy}
          />,
          document.body,
        )
        : null}
    </div>
  )
}
