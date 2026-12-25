/** Attribution required by the Open Database License for data from Open Food Facts. */
export function OpenFoodFactsCredit() {
  return (
    <p className="text-xs text-muted">
      Data from{' '}
      <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer" className="underline hover:text-neutral-200">
        Open Food Facts
      </a>{' '}
      (
      <a
        href="https://opendatacommons.org/licenses/odbl/1.0/"
        target="_blank"
        rel="noreferrer"
        className="underline hover:text-neutral-200"
      >
        ODbL
      </a>
      )
    </p>
  )
}
