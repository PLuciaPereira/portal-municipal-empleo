'use client';

import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { Button } from './Button';

export interface PaginationProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
  scrollToTop?: boolean;
  scrollTargetSelector?: string;
  scrollOffset?: number;
  className?: string;
}

export function Pagination({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50],
  scrollToTop = true,
  scrollTargetSelector,
  scrollOffset = 80,
  className = '',
}: PaginationProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  if (totalItems === 0) return null;

  const safeTotalPages = Math.max(1, totalPages);
  const safeCurrentPage = Math.min(Math.max(1, currentPage), safeTotalPages);

  const handlePageChange = (newPage: number) => {
    if (newPage === safeCurrentPage || newPage < 1 || newPage > safeTotalPages) {
      return;
    }

    onPageChange(newPage);

    if (scrollToTop && typeof window !== 'undefined') {
      const container = containerRef.current;
      if (!container) return;

      // Esperar al siguiente tick para que el nuevo contenido renderice o empiece a actualizarse
      requestAnimationFrame(() => {
        let targetElement: HTMLElement | null = null;

        // 1. Si se especificó un selector de destino explícito:
        if (scrollTargetSelector) {
          targetElement =
            container.closest('section, main, .space-y-4, .space-y-6')?.querySelector(scrollTargetSelector) ||
            document.querySelector(scrollTargetSelector);
        }

        // 2. Si no hay selector explícito, buscar el título de la sección (h1, h2, h3):
        if (!targetElement) {
          // A) Buscar en el contenedor de sección o bloque principal más cercano
          const sectionRoot = container.closest(
            '[data-section-root], section, main > div, .space-y-4, .space-y-5, .space-y-6'
          );

          if (sectionRoot) {
            const sectionTitle =
              sectionRoot.querySelector('[data-section-title]') ||
              sectionRoot.querySelector('h1, h2, h3');
            if (sectionTitle) {
              targetElement = sectionTitle as HTMLElement;
            }
          }

          // B) Si aún no se encontró, explorar elementos hermanos previos o ascendentes
          if (!targetElement) {
            let currentParent: HTMLElement | null = container.parentElement;
            while (currentParent && currentParent !== document.body) {
              const heading = currentParent.querySelector('h1, h2, h3, [data-section-title]');
              if (heading && !container.contains(heading)) {
                targetElement = heading as HTMLElement;
                break;
              }
              currentParent = currentParent.parentElement;
            }
          }

          // C) Fallback: inicio del contenedor de la tabla
          if (!targetElement) {
            const tableWrapperInside = container.closest('.rounded-2xl, .rounded-xl, table');
            const siblingTableWrapper =
              container.parentElement?.previousElementSibling?.matches?.('.rounded-2xl, .rounded-xl, table')
                ? (container.parentElement.previousElementSibling as HTMLElement)
                : (container.previousElementSibling as HTMLElement | null);

            targetElement =
              (tableWrapperInside as HTMLElement | null) ||
              siblingTableWrapper ||
              (container.closest('.space-y-4, .space-y-6, section') as HTMLElement | null);
          }
        }

        if (targetElement) {
          const rect = targetElement.getBoundingClientRect();
          const targetScrollY = Math.max(0, rect.top + window.scrollY - scrollOffset);

          window.scrollTo({
            top: targetScrollY,
            behavior: 'smooth',
          });
        }
      });
    }
  };

  const startItem = (safeCurrentPage - 1) * pageSize + 1;
  const endItem = Math.min(safeCurrentPage * pageSize, totalItems);

  // Generar páginas a mostrar con elipsis inteligente
  const getPageNumbers = () => {
    const pages: (number | string)[] = [];
    const maxVisible = 5;

    if (safeTotalPages <= maxVisible) {
      for (let i = 1; i <= safeTotalPages; i++) pages.push(i);
    } else {
      if (safeCurrentPage <= 3) {
        pages.push(1, 2, 3, 4, '...', safeTotalPages);
      } else if (safeCurrentPage >= safeTotalPages - 2) {
        pages.push(1, '...', safeTotalPages - 3, safeTotalPages - 2, safeTotalPages - 1, safeTotalPages);
      } else {
        pages.push(1, '...', safeCurrentPage - 1, safeCurrentPage, safeCurrentPage + 1, '...', safeTotalPages);
      }
    }
    return pages;
  };

  const pageNumbers = getPageNumbers();

  return (
    <div
      ref={containerRef}
      className={`flex flex-col sm:flex-row items-center justify-between gap-4 py-4 px-2 select-none ${className}`}
      aria-label="Paginación de resultados"
    >
      {/* Resumen de resultados */}
      <div className="text-xs text-muted-foreground order-2 sm:order-1 text-center sm:text-left">
        Mostrando <span className="font-semibold text-foreground">{startItem}</span> a{' '}
        <span className="font-semibold text-foreground">{endItem}</span> de{' '}
        <span className="font-semibold text-foreground">{totalItems}</span> resultados
      </div>

      {/* Controles de paginación */}
      <div className="flex flex-wrap items-center justify-center gap-1.5 order-1 sm:order-2">
        {/* Selector de cantidad por página (opcional) */}
        {onPageSizeChange && (
          <div className="flex items-center gap-1.5 mr-2 pr-2 border-r border-border text-xs text-muted-foreground">
            <span className="hidden md:inline">Por pág:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                onPageSizeChange(Number(e.target.value));
                handlePageChange(1);
              }}
              className="h-8 px-2 rounded-lg border border-border bg-surface text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-brand-800 cursor-pointer"
              aria-label="Cantidad de elementos por página"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Primera página */}
        <Button
          variant="outline"
          size="sm"
          onClick={() => handlePageChange(1)}
          disabled={safeCurrentPage === 1}
          aria-label="Ir a la primera página"
          className="h-8 w-8 p-0 cursor-pointer"
        >
          <ChevronsLeft className="w-4 h-4" />
        </Button>

        {/* Página anterior */}
        <Button
          variant="outline"
          size="sm"
          onClick={() => handlePageChange(safeCurrentPage - 1)}
          disabled={safeCurrentPage === 1}
          aria-label="Página anterior"
          className="h-8 w-8 p-0 cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
        </Button>

        {/* Números de página */}
        <div className="flex items-center gap-1">
          {pageNumbers.map((page, index) => {
            if (page === '...') {
              return (
                <span
                  key={`ellipsis-${index}`}
                  className="px-2 text-xs text-muted-foreground select-none"
                  aria-hidden="true"
                >
                  ...
                </span>
              );
            }

            const pageNum = Number(page);
            const isCurrent = pageNum === safeCurrentPage;

            return (
              <button
                key={pageNum}
                onClick={() => handlePageChange(pageNum)}
                aria-current={isCurrent ? 'page' : undefined}
                className={`h-8 min-w-[32px] px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  isCurrent
                    ? 'bg-brand-800 text-white shadow-2xs font-bold'
                    : 'text-foreground/80 hover:bg-muted border border-border/60 hover:text-foreground'
                }`}
              >
                {pageNum}
              </button>
            );
          })}
        </div>

        {/* Página siguiente */}
        <Button
          variant="outline"
          size="sm"
          onClick={() => handlePageChange(safeCurrentPage + 1)}
          disabled={safeCurrentPage === safeTotalPages}
          aria-label="Página siguiente"
          className="h-8 w-8 p-0 cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </Button>

        {/* Última página */}
        <Button
          variant="outline"
          size="sm"
          onClick={() => handlePageChange(safeTotalPages)}
          disabled={safeCurrentPage === safeTotalPages}
          aria-label="Ir a la última página"
          className="h-8 w-8 p-0 cursor-pointer"
        >
          <ChevronsRight className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}
