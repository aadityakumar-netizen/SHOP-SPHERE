import '../design/catalog.css';
import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { paginationItems } from '../utils/catalogDiscovery';

export default function Pagination({ currentPage, totalPages, onPageChange }) {
  if (totalPages <= 1) return null;
  return (
    <nav className="ss-catalog-pagination" aria-label="Pagination">
      <button type="button" onClick={() => onPageChange(currentPage - 1)} disabled={currentPage <= 1} aria-label="Previous page"><ChevronLeft size={19} /><span>Previous</span></button>
      <div className="ss-catalog-page-numbers">
        {paginationItems(currentPage,totalPages).map(p => typeof p === 'string' ? <span key={p} aria-hidden="true">…</span> :
          <button key={p} type="button" aria-label={`Page ${p}`} aria-current={p === currentPage ? 'page' : undefined} onClick={() => onPageChange(p)}>{p}</button>)}
      </div>
      <span className="ss-catalog-page-summary">{currentPage} / {totalPages}</span>
      <button type="button" onClick={() => onPageChange(currentPage + 1)} disabled={currentPage >= totalPages} aria-label="Next page"><span>Next</span><ChevronRight size={19} /></button>
    </nav>
  );
}
