// Echoes the reference brand mark: the serif Phi logo mark plus a bold
// uppercase stacked wordmark, with a thin tagline underneath - see
// docs/PLAN.md for the product context.
export function Wordmark() {
  return (
    <div className="wordmark">
      <img className="mark" src="/logo-mark.png" alt="" aria-hidden="true" />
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
