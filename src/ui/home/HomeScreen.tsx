// M0 stub. Owner W7a: replace with the full home screen (SPEC §13.3, UI-REFERENCE §10).
export function HomeScreen({ onCreateProject }: { onCreateProject: () => void }) {
  return (
    <div style={{ padding: 32 }}>
      <button onClick={onCreateProject} style={{ background: 'var(--lc-accent)', border: 0, borderRadius: 10, padding: '16px 24px', fontWeight: 600 }}>+ Create project</button>
    </div>
  )
}
