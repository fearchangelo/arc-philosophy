// Echoes the reference brand mark: bold uppercase stacked wordmark, thin
// tagline underneath, and a simple Phi mark - see docs/PLAN.md for the
// product context.
export function Wordmark() {
  return (
    <div className="wordmark">
      <span className="mark" aria-hidden="true">
        Φ
      </span>
      <div>
        <h1>
          Practical
          <br />
          Philosophy
        </h1>
        <div className="tagline">Philosophy Anywhere.</div>
      </div>
    </div>
  );
}
