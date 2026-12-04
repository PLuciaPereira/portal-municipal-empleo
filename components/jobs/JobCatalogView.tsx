'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { Job, Rubro } from '@/types/database';
import { JobCard } from './JobCard';
import { Pagination } from '@/components/ui/Pagination';
import { JobFilters, FilterState } from './JobFilters';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ArrowUpDown } from 'lucide-react';
import {
  SearchIcon,
  UserIcon,
  XMarkIcon,
  ShieldCheckIcon,
} from '@/components/ui/Icons';

interface JobCatalogViewProps {
  initialJobs: Job[];
  rubros: Rubro[];
}

type SortOption = 'recientes' | 'antiguas' | 'titulo';

const PAGE_SIZE = 5;

const parsePageParam = (value: string | null): number => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
};

const parseSortParam = (value: string | null): SortOption => {
  if (value === 'antiguas' || value === 'titulo' || value === 'recientes') {
    return value;
  }
  return 'recientes';
};

export const JobCatalogView: React.FC<JobCatalogViewProps> = ({
  initialJobs,
  rubros,
}) => {
  const searchParams = useSearchParams();
  const router = useRouter();

  // Leer estado inicial desde query params
  const [filters, setFilters] = useState<FilterState>(() => ({
    query: searchParams.get('q') || '',
    rubro: searchParams.get('rubro') || 'todos',
    jornada: searchParams.get('jornada') || 'todas',
    zona: searchParams.get('zona') || 'todas',
    destacadasOnly:
      searchParams.get('destacadas') === '1' || searchParams.get('destacadas') === 'true',
  }));

  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState<number>(() =>
    parsePageParam(searchParams.get('page'))
  );
  const [sortBy, setSortBy] = useState<SortOption>(() =>
    parseSortParam(searchParams.get('orden'))
  );

  // Filtrado reactivo en cliente para máxima velocidad
  const filteredJobs = useMemo(() => {
    return initialJobs.filter((job) => {
      // 1. Filtro por texto
      if (filters.query.trim()) {
        const q = filters.query.toLowerCase().trim();
        const matchesTitle = job.titulo.toLowerCase().includes(q);
        const matchesDesc = job.descripcion.toLowerCase().includes(q);
        const matchesReq = job.requisitos.toLowerCase().includes(q);
        const matchesComp = job.company?.nombre_fantasia.toLowerCase().includes(q);
        const matchesRub =
          job.rubro?.nombre.toLowerCase().includes(q) ||
          (job.rubros?.some((r) => r.nombre.toLowerCase().includes(q)) ?? false);

        if (!matchesTitle && !matchesDesc && !matchesReq && !matchesComp && !matchesRub) {
          return false;
        }
      }

      // 2. Filtro por rubro (admite nombre o ID en rubro principal y ofertas_rubros)
      if (filters.rubro !== 'todos') {
        const target = filters.rubro.toLowerCase().trim();
        const currentRubro = job.rubro?.nombre.toLowerCase() || '';
        const matchesPrimary =
          currentRubro.includes(target) ||
          target === job.rubro?.id.toString() ||
          target === job.rubro_id?.toString();
        const matchesSecondary =
          job.rubros?.some(
            (r) => r.nombre.toLowerCase().includes(target) || r.id.toString() === target
          ) ?? false;

        if (!matchesPrimary && !matchesSecondary) {
          return false;
        }
      }

      // 3. Filtro por jornada
      if (filters.jornada !== 'todas') {
        if (!job.tipo_jornada.toLowerCase().includes(filters.jornada.toLowerCase())) {
          return false;
        }
      }

      // 4. Filtro por zona
      if (filters.zona !== 'todas') {
        if (!job.ubicacion.toLowerCase().includes(filters.zona.toLowerCase())) {
          return false;
        }
      }

      // 5. Filtro destacadas
      if (filters.destacadasOnly && !job.destacada) {
        return false;
      }

      return true;
    }).sort((a, b) => {
      if (sortBy === 'titulo') {
        return (a.titulo || '').localeCompare(b.titulo || '', 'es', { sensitivity: 'base' });
      }
      // Orden estrictamente cronológico: la última oferta publicada es la primera en verse
      const dateA = a.fecha_revision || a.created_at;
      const dateB = b.fecha_revision || b.created_at;
      const timeA = dateA ? new Date(dateA).getTime() : 0;
      const timeB = dateB ? new Date(dateB).getTime() : 0;
      return sortBy === 'recientes' ? timeB - timeA : timeA - timeB;
    });
  }, [initialJobs, filters, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredJobs.length / PAGE_SIZE));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

  const paginatedJobs = useMemo(() => {
    const start = (safeCurrentPage - 1) * PAGE_SIZE;
    return filteredJobs.slice(start, start + PAGE_SIZE);
  }, [filteredJobs, safeCurrentPage]);

  // Sincronizar URL con filtros, orden y página actual
  useEffect(() => {
    const params = new URLSearchParams();
    if (filters.query) params.set('q', filters.query);
    if (filters.rubro && filters.rubro !== 'todos') params.set('rubro', filters.rubro);
    if (filters.jornada && filters.jornada !== 'todas') params.set('jornada', filters.jornada);
    if (filters.zona && filters.zona !== 'todas') params.set('zona', filters.zona);
    if (filters.destacadasOnly) params.set('destacadas', '1');
    if (sortBy !== 'recientes') params.set('orden', sortBy);
    if (safeCurrentPage > 1) params.set('page', String(safeCurrentPage));

    const nextQueryStr = params.toString();
    const currentQueryStr =
      typeof window !== 'undefined' ? window.location.search.replace(/^\?/, '') : '';

    if (nextQueryStr !== currentQueryStr) {
      const newUrl = nextQueryStr ? `/ofertas?${nextQueryStr}` : '/ofertas';
      router.replace(newUrl, { scroll: false });
    }
  }, [filters, sortBy, safeCurrentPage, router]);

  const handleFiltersChange = (nextFilters: FilterState) => {
    setFilters(nextFilters);
    setCurrentPage(1);
  };

  const handleSortChange = (nextSort: SortOption) => {
    setSortBy(nextSort);
    setCurrentPage(1);
  };

  const handleReset = () => {
    setFilters({
      query: '',
      rubro: 'todos',
      jornada: 'todas',
      zona: 'todas',
      destacadasOnly: false,
    });
    setCurrentPage(1);
  };

  const startItem = filteredJobs.length === 0 ? 0 : (safeCurrentPage - 1) * PAGE_SIZE + 1;
  const endItem = Math.min(safeCurrentPage * PAGE_SIZE, filteredJobs.length);

  const hasActiveFilters =
    filters.query !== '' ||
    filters.rubro !== 'todos' ||
    filters.jornada !== 'todas' ||
    filters.zona !== 'todas' ||
    filters.destacadasOnly;

  return (
    <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 py-6 sm:py-8 space-y-6">
      {/* Banner de Cabecera Compacto Full-Width */}
      <div className="bg-gradient-to-r from-brand-950 via-brand-900 to-brand-800 border border-brand-950/40 rounded-2xl px-5 py-4 sm:px-8 sm:py-5 text-white relative overflow-hidden shadow-xs">
        <div className="relative z-10 max-w-4xl space-y-1.5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-white/10 border border-white/15 text-white/95 text-[11px] font-semibold backdrop-blur-xs leading-none">
            <ShieldCheckIcon className="w-3 h-3 text-emerald-300" />
            Bolsa de Empleo Municipal &bull; Funes, Santa Fe
          </div>
          <h1 className="text-xl sm:text-2xl lg:text-3xl font-extrabold tracking-tight text-white font-sans">
            Ofertas laborales vigentes en Funes
          </h1>
          <p className="text-xs sm:text-sm text-brand-100/90 leading-relaxed max-w-3xl">
            Búsquedas activas en comercios y empresas de la ciudad.          </p>
        </div>
      </div>

      {/* Etiquetas de filtros activos */}
      {hasActiveFilters && (
        <div className="flex flex-wrap items-center gap-2 pt-1 pb-2">
          <span className="text-xs font-semibold text-muted-foreground mr-1">Filtros aplicados:</span>

          {filters.query && (
            <Badge variant="brand" className="gap-1.5 pl-2.5 pr-1.5 py-1 max-w-full">
              <span className="truncate max-w-[180px] sm:max-w-xs">Búsqueda: &ldquo;{filters.query}&rdquo;</span>
              <button
                type="button"
                onClick={() => handleFiltersChange({ ...filters, query: '' })}
                className="hover:text-brand-950 p-0.5 cursor-pointer"
                aria-label="Quitar filtro de búsqueda"
              >
                <XMarkIcon className="w-3.5 h-3.5" />
              </button>
            </Badge>
          )}

          {filters.rubro !== 'todos' && (
            <Badge variant="brand" className="gap-1.5 pl-2.5 pr-1.5 py-1">
              <span>Rubro: {filters.rubro}</span>
              <button
                type="button"
                onClick={() => handleFiltersChange({ ...filters, rubro: 'todos' })}
                className="hover:text-brand-950 p-0.5 cursor-pointer"
                aria-label="Quitar filtro de rubro"
              >
                <XMarkIcon className="w-3.5 h-3.5" />
              </button>
            </Badge>
          )}

          {filters.jornada !== 'todas' && (
            <Badge variant="zinc" className="gap-1.5 pl-2.5 pr-1.5 py-1">
              <span>Jornada: {filters.jornada}</span>
              <button
                type="button"
                onClick={() => handleFiltersChange({ ...filters, jornada: 'todas' })}
                className="hover:text-foreground p-0.5 cursor-pointer"
                aria-label="Quitar filtro de jornada"
              >
                <XMarkIcon className="w-3.5 h-3.5" />
              </button>
            </Badge>
          )}

          {filters.zona !== 'todas' && (
            <Badge variant="brand" className="gap-1.5 pl-2.5 pr-1.5 py-1">
              <span>Zona: {filters.zona}</span>
              <button
                type="button"
                onClick={() => handleFiltersChange({ ...filters, zona: 'todas' })}
                className="hover:text-brand-950 p-0.5 cursor-pointer"
                aria-label="Quitar filtro de zona"
              >
                <XMarkIcon className="w-3.5 h-3.5" />
              </button>
            </Badge>
          )}

          {filters.destacadasOnly && (
            <Badge variant="brand" className="gap-1.5 pl-2.5 pr-1.5 py-1">
              <span>Solo destacadas</span>
              <button
                type="button"
                onClick={() => handleFiltersChange({ ...filters, destacadasOnly: false })}
                className="hover:text-brand-950 p-0.5 cursor-pointer"
                aria-label="Quitar filtro de solo destacadas"
              >
                <XMarkIcon className="w-3.5 h-3.5" />
              </button>
            </Badge>
          )}

          <button
            type="button"
            onClick={handleReset}
            className="text-xs text-destructive hover:text-rose-800 font-semibold ml-2 hover:underline cursor-pointer"
          >
            Limpiar todos
          </button>
        </div>
      )}

      {/* Contenedor Principal: Sidebar Filtros + Grilla de Ofertas */}
      <div className="flex flex-col lg:flex-row gap-5 lg:gap-8 items-start">
        <JobFilters
          filters={filters}
          rubros={rubros}
          totalResults={filteredJobs.length}
          onFilterChange={handleFiltersChange}
          onReset={handleReset}
          isMobileOpen={isMobileOpen}
          setIsMobileOpen={setIsMobileOpen}
        />

        {/* Listado de Ofertas */}
        <section className="flex-1 w-full min-w-0 space-y-4">
          <div
            data-section-title
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm text-muted-foreground pb-3 border-b border-border"
          >
            <span>
              {totalPages > 1 ? (
                <>
                  Mostrando <strong className="text-foreground font-bold">{startItem}&ndash;{endItem}</strong> de{' '}
                  <strong className="text-foreground font-bold">{filteredJobs.length}</strong> ofertas laborales en Funes
                </>
              ) : (
                <>
                  Mostrando <strong className="text-foreground font-bold">{filteredJobs.length}</strong>{' '}
                  {filteredJobs.length === 1 ? 'oferta laboral' : 'ofertas laborales'} en Funes
                </>
              )}
            </span>
            <div className="flex items-center gap-2">
              <label htmlFor="catalog-sort" className="text-xs text-zinc-500 font-medium flex items-center gap-1 shrink-0">
                <ArrowUpDown className="w-3.5 h-3.5 text-zinc-400" />
                <span>Ordenar:</span>
              </label>
              <select
                id="catalog-sort"
                value={sortBy}
                onChange={(e) => handleSortChange(e.target.value as SortOption)}
                className="text-xs px-2.5 py-1.5 rounded-xl border border-zinc-200 bg-white font-semibold text-zinc-800 cursor-pointer focus:outline-none focus:ring-2 focus:ring-brand-800 shadow-2xs"
              >
                <option value="recientes">Más recientes primero</option>
                <option value="antiguas">Más antiguas primero</option>
                <option value="titulo">Título (A - Z)</option>
              </select>
            </div>
          </div>

          {filteredJobs.length > 0 ? (
            <>
              <div className="grid grid-cols-1 2xl:grid-cols-2 gap-4">
                {paginatedJobs.map((job) => (
                  <JobCard key={job.id} job={job} />
                ))}
              </div>
              {filteredJobs.length > PAGE_SIZE && (
                <div className="pt-2">
                  <Pagination
                    currentPage={safeCurrentPage}
                    totalPages={totalPages}
                    totalItems={filteredJobs.length}
                    pageSize={PAGE_SIZE}
                    onPageChange={setCurrentPage}
                  />
                </div>
              )}
            </>
          ) : (
            /* Estado sin resultados */
            <div className="bg-surface rounded-2xl border border-border p-8 sm:p-12 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-brand-100 text-brand-800 mx-auto flex items-center justify-center border border-brand-200">
                <SearchIcon className="w-7 h-7" />
              </div>
              <div className="space-y-1 max-w-sm mx-auto">
                <h3 className="text-lg font-bold text-foreground">
                  No se encontraron ofertas coincidentes
                </h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Probá modificando o limpiando los filtros para ver todas las oportunidades disponibles en Funes.
                </p>
              </div>
              <div className="pt-2">
                <Button variant="secondary" size="md" onClick={handleReset}>
                  Restablecer todos los filtros
                </Button>
              </div>
            </div>
          )}

          {/* Banner de invitación a registrar CV general */}
          <div className="bg-surface rounded-2xl border border-border p-5 sm:p-8 mt-8 flex flex-col sm:flex-row items-center justify-between gap-6 shadow-xs">
            <div className="flex items-start gap-4 min-w-0">
              <div className="w-12 h-12 rounded-xl bg-brand-100 text-brand-800 flex items-center justify-center shrink-0 border border-brand-200">
                <UserIcon className="w-6 h-6" />
              </div>
              <div className="space-y-1 min-w-0">
                <h4 className="font-bold text-foreground text-base">
                  ¿No encontraste un puesto afín a tu perfil?
                </h4>
                <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                  Cargá tus datos y tu CV en la base general de la Oficina de Empleo. Cuando una empresa busque un perfil similar al tuyo, podremos convocarte directamente.
                </p>
              </div>
            </div>
            <Button
              href="/registro"
              variant="outline"
              size="md"
              className="shrink-0 w-full sm:w-auto"
            >
              Registrar mi perfil
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
};
