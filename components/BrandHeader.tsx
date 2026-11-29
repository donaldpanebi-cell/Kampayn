export function BrandHeader() {
  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <span />
        </span>
        <div className="brand-text">
          <h1>PANUGO CHART LAB</h1>
          <p>Music analysis, chart workshop &amp; playable preview</p>
        </div>
      </div>
      <div className="topbar-meta">
        <span className="chip chip-quiet">Phase 4</span>
        <span className="chip chip-live">
          <span className="dot" aria-hidden="true" />
          Browser-local processing
        </span>
      </div>
    </header>
  );
}
