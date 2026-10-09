export default function Pagination({ page, totalPages, total, limit, onPage }) {
  if (!total) return null;
  const from = (page - 1) * limit + 1;
  const to = Math.min(page * limit, total);
  return (
    <nav className="pagination" aria-label="Pagination">
      <span>Showing {from}-{to} of {total}</span>
      <div>
        <button type="button" className="btn" onClick={() => onPage(page - 1)} disabled={page <= 1}>Previous</button>
        <span className="page-indicator">Page {page} of {totalPages}</span>
        <button type="button" className="btn" onClick={() => onPage(page + 1)} disabled={page >= totalPages}>Next</button>
      </div>
    </nav>
  );
}
