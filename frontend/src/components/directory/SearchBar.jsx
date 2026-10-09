// Shared by Person 3 (coordinator directory) and Person 8 (advisor directory): same component, different props.
export default function SearchBar({ value, onChange, label = 'Search', placeholder }) {
  return (
    <div className="field search">
      <label htmlFor="directory-search">{label}</label>
      <input
        id="directory-search"
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
      />
    </div>
  );
}
