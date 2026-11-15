import { useCallback, useEffect, useMemo, useState, type DragEvent } from 'react'
import { Clapperboard, Ellipsis, FolderPlus, House, Info, LayoutGrid, List, Plus, RectangleHorizontal, RectangleVertical, Settings, Square, Trash } from 'lucide-react'
import type { ProjectSummary, TrashedProject } from '../../../shared/ipc'
import { TPS } from '../../../shared/time'
import { Button, IconButton, Menu, Modal, SearchField, Select, TextField, toast, type MenuEntry } from '../common'
import { Brand, WindowControls } from '../shell/WindowControls'
import { createProject, importMedia, openProject } from '../../app/session'
import { useUiStore } from '../../app/uiStore'
import { dialogs } from '../../testing/hooks'
import './home.css'

type View = 'home' | 'trash'
type Sort = 'modified' | 'name' | 'created'

function fmtDuration(t: number): string {
  const s = Math.round(t / TPS)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}
export function relativeTime(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime()
  if (!Number.isFinite(t)) return ''
  const s = Math.max(0, (now - t) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`
  return new Date(t).toLocaleDateString()
}
function fmtSize(b: number): string {
  if (b < 1024) return `${b} B`
  if (b < 1024 ** 2) return `${(b / 1024).toFixed(0)} KB`
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toFixed(1)} MB`
  return `${(b / 1024 ** 3).toFixed(2)} GB`
}
const errMsg = (e: unknown) => (e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e))

const QUICK: { label: string; aspect: string; width: number; height: number; icon: typeof Square }[] = [
  { label: '16:9 Landscape', aspect: '16:9', width: 1920, height: 1080, icon: RectangleHorizontal },
  { label: '9:16 Vertical', aspect: '9:16', width: 1080, height: 1920, icon: RectangleVertical },
  { label: '1:1 Square', aspect: '1:1', width: 1080, height: 1080, icon: Square },
]

function Cover({ p }: { p: ProjectSummary }) {
  const [broken, setBroken] = useState(false)
  return (
    <div className="lc-pcard__cover">
      {p.coverUrl && !broken ? (
        <img src={p.coverUrl} alt="" draggable={false} onError={() => setBroken(true)} />
      ) : (
        <div className="lc-pcard__placeholder">
          <Clapperboard size={28} />
        </div>
      )}
      {p.duration > 0 && <span className="lc-pcard__badge">{fmtDuration(p.duration)}</span>}
      {p.missingMedia > 0 && <span className="lc-pcard__missing">{p.missingMedia} missing</span>}
    </div>
  )
}

/** Home: sidebar, Create project + quick-start, projects grid/list with search, sort and ⋯ actions; Trash view. */
export function HomeScreen(_props: { onCreateProject?: () => void } = {}) {
  const [view, setView] = useState<View>('home')
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null)
  const [trash, setTrash] = useState<TrashedProject[]>([])
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('modified')
  const [layout, setLayout] = useState<'grid' | 'list'>(() => {
    try {
      return localStorage.getItem('lincut.home.layout') === 'list' ? 'list' : 'grid'
    } catch {
      return 'grid'
    }
  })
  const [renaming, setRenaming] = useState<ProjectSummary | null>(null)
  const [renameText, setRenameText] = useState('')
  const [dropping, setDropping] = useState(false)
  const openSettings = useUiStore((s) => s.openSettings)

  const refresh = useCallback(async () => {
    try {
      const [list, tr] = await Promise.all([window.lincut.projects.list(), window.lincut.projects.listTrash().catch(() => [] as TrashedProject[])])
      setProjects(list)
      setTrash(tr)
    } catch (e) {
      setProjects([])
      toast(`Could not list projects: ${errMsg(e)}`, 'error')
    }
  }, [])

  useEffect(() => {
    void refresh()
    window.lincut.win.setTitle('LinCut')
    const onFocus = () => void refresh()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])

  useEffect(() => {
    try {
      localStorage.setItem('lincut.home.layout', layout)
    } catch {
      // ignore
    }
  }, [layout])

  const shown = useMemo(() => {
    const src: ProjectSummary[] = view === 'trash' ? trash : projects ?? []
    const q = query.trim().toLowerCase()
    const list = q ? src.filter((p) => p.name.toLowerCase().includes(q)) : [...src]
    list.sort((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name) : sort === 'created' ? b.createdAt.localeCompare(a.createdAt) : b.modifiedAt.localeCompare(a.modifiedAt),
    )
    return list
  }, [projects, trash, view, query, sort])

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn()
      if (ok) toast(ok, { kind: 'success', duration: 1800 })
    } catch (e) {
      toast(errMsg(e), 'error')
    }
    await refresh()
  }

  const cardMenu = (p: ProjectSummary): MenuEntry[] =>
    view === 'trash'
      ? [
          { label: 'Restore', onSelect: () => run(() => window.lincut.projects.restore(p.id), 'Project restored') },
          'separator',
          { label: 'Delete forever', danger: true, onSelect: () => run(() => window.lincut.projects.purge(p.id), 'Project deleted') },
        ]
      : [
          { label: 'Open', onSelect: () => void openProject(p.id) },
          { label: 'Rename', onSelect: () => { setRenaming(p); setRenameText(p.name) } },
          { label: 'Duplicate', onSelect: () => run(() => window.lincut.projects.duplicate(p.id), 'Project duplicated') },
          'separator',
          { label: 'Move to Trash', danger: true, onSelect: () => run(() => window.lincut.projects.trash(p.id), 'Moved to Trash') },
        ]

  const newFromFiles = async (paths?: string[]) => {
    const list = paths ?? (await dialogs.openMedia({ multi: true, kind: 'any' }).catch(() => [] as string[]))
    if (!list.length) return
    const p = await createProject({})
    if (p) await importMedia(list, { addToTimeline: true })
  }

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    setDropping(false)
    if (!Array.from(e.dataTransfer.types).includes('Files') || view !== 'home') return
    e.preventDefault()
    const paths = Array.from(e.dataTransfer.files).map((f) => {
      try {
        return window.lincut.media.pathForFile(f)
      } catch {
        return ''
      }
    }).filter(Boolean)
    if (paths.length) void newFromFiles(paths)
  }

  const commitRename = async () => {
    const p = renaming
    const name = renameText.trim()
    setRenaming(null)
    if (p && name && name !== p.name) await run(() => window.lincut.projects.rename(p.id, name))
  }

  return (
    <div className="lc-home">
      <header className="lc-home__topbar" onDoubleClick={(e) => e.target === e.currentTarget && window.lincut.win.toggleMaximize()}>
        <Brand />
        <div style={{ flex: 1 }} />
        <WindowControls />
      </header>
      <div className="lc-home__body">
        <nav className="lc-home__sidebar" aria-label="Home navigation">
          <Button variant="primary" size="lg" icon={Plus} block onClick={() => void createProject({})} data-testid="sidebar-create">
            Create project
          </Button>
          <div className="lc-home__nav">
            <button type="button" className={`lc-home__navitem${view === 'home' ? ' lc-home__navitem--active' : ''}`} onClick={() => setView('home')}>
              <House size={16} /> Home
            </button>
            <button type="button" className={`lc-home__navitem${view === 'trash' ? ' lc-home__navitem--active' : ''}`} onClick={() => setView('trash')}>
              <Trash size={16} /> Trash {trash.length > 0 && <span className="lc-home__count">{trash.length}</span>}
            </button>
          </div>
          <div style={{ flex: 1 }} />
          <div className="lc-home__nav">
            <button type="button" className="lc-home__navitem" onClick={() => openSettings('general')}>
              <Settings size={16} /> Settings
            </button>
            <button type="button" className="lc-home__navitem" onClick={() => openSettings('about')}>
              <Info size={16} /> Diagnostics
            </button>
          </div>
        </nav>

        <main
          className={`lc-home__main${dropping ? ' lc-home__main--drop' : ''}`}
          onDragOver={(e) => {
            if (view === 'home' && Array.from(e.dataTransfer.types).includes('Files')) {
              e.preventDefault()
              setDropping(true)
            }
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setDropping(false)
          }}
          onDrop={onDrop}
        >
          {view === 'home' && (
            <section className="lc-home__hero">
              <button type="button" className="lc-home__create" onClick={() => void createProject({})} data-testid="create-project">
                <span className="lc-home__create-icon">
                  <Plus size={22} strokeWidth={2.5} />
                </span>
                <span className="lc-home__create-text">
                  <span className="lc-home__create-title">Create project</span>
                  <span className="lc-home__create-sub">Start from your media</span>
                </span>
              </button>
              <div className="lc-home__quick">
                <div className="lc-home__quick-row">
                  {QUICK.map((q) => (
                    <button
                      key={q.aspect}
                      type="button"
                      className="lc-home__chip"
                      onClick={() => void createProject({ aspect: q.aspect, width: q.width, height: q.height })}
                    >
                      <q.icon size={14} /> {q.label}
                    </button>
                  ))}
                </div>
                <button type="button" className="lc-home__chip lc-home__chip--ghost" onClick={() => void newFromFiles()}>
                  <FolderPlus size={14} /> Import media to new project
                </button>
              </div>
            </section>
          )}

          <div className="lc-home__toolbar">
            <h2 className="lc-home__heading">
              {view === 'trash' ? 'Trash' : 'Projects'} <span className="lc-home__heading-count">({shown.length})</span>
            </h2>
            <div style={{ flex: 1 }} />
            <SearchField value={query} onChange={setQuery} placeholder="Search projects" width={240} />
            <Select<Sort>
              value={sort}
              onChange={setSort}
              width={170}
              aria-label="Sort"
              options={[
                { value: 'modified', label: 'Sort: Last edited' },
                { value: 'created', label: 'Sort: Created' },
                { value: 'name', label: 'Sort: Name' },
              ]}
            />
            <IconButton icon={LayoutGrid} label="Grid view" active={layout === 'grid'} onClick={() => setLayout('grid')} />
            <IconButton icon={List} label="List view" active={layout === 'list'} onClick={() => setLayout('list')} />
          </div>
          {view === 'trash' && <div className="lc-home__note">Items are deleted after 30 days.</div>}

          {projects === null ? null : shown.length === 0 ? (
            <div className="lc-home__empty">
              <div className="lc-home__empty-art">
                <Clapperboard size={40} />
              </div>
              <div className="lc-home__empty-title">{view === 'trash' ? 'Trash is empty' : query ? 'No matching projects' : 'No projects yet'}</div>
              {view === 'home' && !query && (
                <>
                  <div className="lc-home__empty-sub">Create a project, or drop videos, audio and images here.</div>
                  <Button variant="primary" icon={Plus} onClick={() => void createProject({})}>
                    Create project
                  </Button>
                </>
              )}
            </div>
          ) : layout === 'grid' ? (
            <div className="lc-home__grid" data-testid="project-grid">
              {shown.map((p) => (
                <div
                  key={p.id}
                  className="lc-pcard"
                  role="button"
                  tabIndex={0}
                  data-project-id={p.id}
                  title={p.name}
                  onDoubleClick={() => view === 'home' && void openProject(p.id)}
                  onKeyDown={(e) => e.key === 'Enter' && view === 'home' && void openProject(p.id)}
                >
                  <Cover p={p} />
                  <div className="lc-pcard__name">{p.name}</div>
                  <div className="lc-pcard__meta">
                    {p.width}×{p.height} · {relativeTime(view === 'trash' ? (p as TrashedProject).deletedAt : p.modifiedAt)}
                  </div>
                  <div className="lc-pcard__more" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                    <Menu items={cardMenu(p)} placement="bottom-end">
                      <IconButton icon={Ellipsis} label="More" size="sm" tooltip={false} />
                    </Menu>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="lc-home__list" role="table">
              <div className="lc-home__row lc-home__row--head" role="row">
                <span>Name</span>
                <span>Duration</span>
                <span>Resolution</span>
                <span>{view === 'trash' ? 'Deleted' : 'Modified'}</span>
                <span>Size</span>
                <span />
              </div>
              {shown.map((p) => (
                <div key={p.id} className="lc-home__row" role="row" onDoubleClick={() => view === 'home' && void openProject(p.id)}>
                  <span className="lc-home__row-name">{p.name}</span>
                  <span>{fmtDuration(p.duration)}</span>
                  <span>
                    {p.width}×{p.height}
                  </span>
                  <span>{relativeTime(view === 'trash' ? (p as TrashedProject).deletedAt : p.modifiedAt)}</span>
                  <span>{fmtSize(p.sizeBytes)}</span>
                  <span onDoubleClick={(e) => e.stopPropagation()}>
                    <Menu items={cardMenu(p)} placement="bottom-end">
                      <IconButton icon={Ellipsis} label="More" size="sm" tooltip={false} />
                    </Menu>
                  </span>
                </div>
              ))}
            </div>
          )}
        </main>
      </div>

      <Modal
        open={renaming !== null}
        onClose={() => setRenaming(null)}
        title="Rename project"
        width={420}
        footer={
          <>
            <Button onClick={() => setRenaming(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => void commitRename()}>
              Rename
            </Button>
          </>
        }
      >
        <TextField value={renameText} onChange={setRenameText} autoFocus style={{ width: '100%' }} onKeyDown={(e) => e.key === 'Enter' && void commitRename()} />
      </Modal>
    </div>
  )
}
