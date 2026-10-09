// fields: [{ key, label, options: [{ value, label }], allLabel? }]
// values: { [key]: string }.  Filters combine; "Clear filters" resets all of them (Req 52).
export default function FilterPanel({ fields, values, onChange, onClear, children }) {
  const active = fields.some((f) => values[f.key]);
  return (
    <fieldset className="filters">
      <legend>Filters</legend>
      <div className="filter-grid">
        {fields.map((f) => (
          <div className="field" key={f.key}>
            <label htmlFor={`filter-${f.key}`}>{f.label}</label>
            <select id={`filter-${f.key}`} value={values[f.key] || ''} onChange={(e) => onChange(f.key, e.target.value)}>
              <option value="">{f.allLabel || 'All'}</option>
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
        ))}
      </div>
      <div className="filter-actions">
        {children}
        <button type="button" className="btn btn-quiet" onClick={onClear} disabled={!active}>Clear filters</button>
      </div>
    </fieldset>
  );
}
