export function WorkspaceLoading({ title = "워크스페이스" }: { title?: string }) {
  return <main id="main-content" className="vl-main" aria-busy="true" aria-label={`${title} 불러오는 중`}>
    <header className="vl-page-heading"><h1>{title}</h1></header>
    <p role="status">저장된 데이터를 불러오고 있습니다.</p>
    <div className="vl-two-col" aria-hidden="true">{[0, 1].map(key => <section className="vl-card" key={key}>
      {[75, 100, 55].map(width => <div key={width} style={{ height: 18, width: `${width}%`, marginBottom: 18, borderRadius: 6, background: "var(--vl-border, #e8ecf2)" }}/>) }
    </section>)}</div>
  </main>;
}
