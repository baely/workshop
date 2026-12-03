import type { AdditionalRepo } from '../../../server/src/api-types.ts';

/**
 * The other repositories a repository's agents get beside it: each to read, or to change (Workshop then opens a
 * pull request there). `options` are the other repositories on the same connection.
 */
export function AdditionalRepos({ value, options, onChange }: { value: AdditionalRepo[]; options: string[]; onChange: (next: AdditionalRepo[]) => void }) {
  const free = options.filter((o) => !value.some((v) => v.repo === o));
  return (
    <div className="stack">
      {value.map((a) => (
        <div className="row" key={a.repo}>
          <span className="mono small grow">{a.repo}</span>
          <select aria-label={`What agents may do in ${a.repo}`} value={a.access} onChange={(e) => onChange(value.map((v) => (v.repo === a.repo ? { ...v, access: e.target.value as AdditionalRepo['access'] } : v)))}>
            <option value="read">Read only</option>
            <option value="write">Change and open pull requests</option>
          </select>
          <button type="button" onClick={() => onChange(value.filter((v) => v.repo !== a.repo))} aria-label={`Remove ${a.repo}`}>
            Remove
          </button>
        </div>
      ))}
      {free.length > 0 && value.length < 5 && (
        <select aria-label="Add an additional repository" value="" onChange={(e) => e.target.value && onChange([...value, { repo: e.target.value, access: 'read' }])}>
          <option value="">Add a repository…</option>
          {free.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      )}
      {!free.length && !value.length && <span className="small muted">No other repositories on this GitHub connection.</span>}
    </div>
  );
}
