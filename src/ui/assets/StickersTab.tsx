import { useMemo } from 'react'
import { EMOJI, EMOJI_CATEGORIES, EMOJI_FONT_FAMILY, searchEmoji, type EmojiDef } from '../../../shared/catalog'
import { addStickerAtPlayhead, DND, setDragPayload } from './actions'
import { Chip, EmptyHint, SearchField, Section, SubNav, TabLayout } from './parts'
import { useAssetPanelStore } from './panelState'

const EMOJI_STYLE = { fontFamily: `"${EMOJI_FONT_FAMILY}", "Apple Color Emoji", "Segoe UI Emoji", sans-serif` }

export function StickersTab() {
  const category = useAssetPanelStore((s) => s.subNav.stickers ?? 'all')
  const setSubNav = useAssetPanelStore((s) => s.setSubNav)
  const query = useAssetPanelStore((s) => s.query.stickers ?? '')
  const setQuery = useAssetPanelStore((s) => s.setQuery)

  const groups = useMemo(() => {
    if (query.trim()) return [{ id: 'results', name: 'Results', items: searchEmoji(query) }]
    const cats = category === 'all' ? EMOJI_CATEGORIES : EMOJI_CATEGORIES.filter((c) => c.id === category)
    return cats.map((c) => ({ id: c.id, name: c.name, items: EMOJI.filter((e) => e.category === c.id) }))
  }, [category, query])

  return (
    <TabLayout
      testId="asset-tab-stickers"
      subNav={<SubNav items={[{ id: 'emoji', label: 'Emoji' }]} active="emoji" onSelect={() => undefined} />}
      toolbar={
        <>
          <div className="lc-assets__toolbar-row">
            <SearchField value={query} onChange={(v) => setQuery('stickers', v)} placeholder="Search stickers" />
          </div>
          <div className="lc-assets__toolbar-row lc-assets__toolbar-row--chips">
            <Chip active={category === 'all'} onClick={() => setSubNav('stickers', 'all')}>
              All
            </Chip>
            {EMOJI_CATEGORIES.map((c) => (
              <Chip key={c.id} active={category === c.id} onClick={() => setSubNav('stickers', c.id)}>
                <span style={EMOJI_STYLE} aria-hidden>
                  {c.icon}
                </span>{' '}
                {c.name}
              </Chip>
            ))}
          </div>
        </>
      }
    >
      {groups.every((g) => g.items.length === 0) && <EmptyHint>No stickers match.</EmptyHint>}
      {groups.map((g) =>
        g.items.length ? (
          <Section key={g.id} title={g.name}>
            <div className="lc-ap-emoji-grid">
              {g.items.map((e, i) => (
                <EmojiCell key={`${g.id}-${i}-${e.char}`} def={e} />
              ))}
            </div>
          </Section>
        ) : null,
      )}
    </TabLayout>
  )
}

function EmojiCell({ def }: { def: EmojiDef }) {
  const source = { kind: 'emoji' as const, char: def.char }
  return (
    <button
      type="button"
      className="lc-ap-emoji-cell"
      style={EMOJI_STYLE}
      title={def.keywords.join(', ')}
      aria-label={`Sticker ${def.keywords[0] ?? def.char}`}
      draggable
      onDragStart={(e) => setDragPayload(e, DND.sticker, { source })}
      onClick={(e) => {
        if (e.detail <= 1) addStickerAtPlayhead(source)
      }}
      data-testid={`sticker-${def.char}`}
    >
      {def.char}
    </button>
  )
}
