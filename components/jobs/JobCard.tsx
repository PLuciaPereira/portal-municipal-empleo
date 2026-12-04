import React from 'react';
import Link from 'next/link';
import { Job } from '@/types/database';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import {
  MapPinIcon,
  ClockIcon,
  BuildingIcon,
  CalendarIcon,
  SparklesIcon,
  UserIcon,
} from '@/components/ui/Icons';

interface JobCardProps {
  job: Job;
}

export const JobCard: React.FC<JobCardProps> = ({ job }) => {
  // Formateo de fecha de publicación efectiva (fecha_revision o created_at)
  const effectiveDate = job.fecha_revision || job.created_at;
  const dateObj = new Date(effectiveDate);
  const isToday =
    new Date().toDateString() === dateObj.toDateString();
  const formattedDate = isToday
    ? 'Hoy'
    : dateObj.toLocaleDateString('es-AR', {
        day: 'numeric',
        month: 'short',
      });

  return (
    <article className="group bg-surface rounded-2xl border border-zinc-200/90 hover:border-brand-700/60 hover:shadow-xs transition-all duration-150 p-4 sm:p-6 flex flex-col justify-between space-y-4 min-w-0 w-full overflow-hidden">
      <div className="space-y-3 min-w-0">
        {/* Encabezado y Badges */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {job.rubros && job.rubros.length > 0 ? (
              job.rubros.map((r) => (
                <Badge key={r.id} variant="brand" size="sm" className="max-w-full break-words">
                  {r.nombre}
                </Badge>
              ))
            ) : job.rubro ? (
              <Badge variant="brand" size="sm" className="max-w-full break-words">
                {job.rubro.nombre}
              </Badge>
            ) : null}
            <Badge variant="zinc" size="sm" className="max-w-full break-words">
              {job.tipo_jornada}
            </Badge>
            {job.destacada && (
              <Badge variant="brand" size="sm" className="gap-1 font-bold">
                <SparklesIcon className="w-3 h-3 text-brand-700 shrink-0" />
                Destacada
              </Badge>
            )}
          </div>
          <span className="text-xs text-zinc-500 flex items-center gap-1 font-medium bg-zinc-50 px-2 py-0.5 rounded-md border border-zinc-200/60 shrink-0">
            <CalendarIcon className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span>Publicada: {formattedDate}</span>
          </span>
        </div>

        {/* Título y Empresa */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 min-w-0">
          <div className="min-w-0 flex-1">
            <h3 className="text-lg sm:text-xl font-extrabold text-zinc-900 group-hover:text-brand-800 transition-colors tracking-tight font-sans break-words">
              <Link href={`/ofertas/${job.id}`} className="focus:outline-none">
                {job.titulo}
              </Link>
            </h3>
            <p className="text-xs sm:text-sm text-zinc-600 mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-medium min-w-0">
              <BuildingIcon className="w-4 h-4 text-zinc-400 shrink-0" />
              <span className="font-bold text-zinc-800 break-words">{job.company?.nombre_fantasia || 'Empresa local de Funes'}</span>
              <span className="text-brand-900 font-semibold">• Prioridad residentes de Funes</span>
            </p>
          </div>

          <div className="inline-flex self-start items-center gap-1.5 text-xs font-bold text-brand-900 bg-brand-50 border border-brand-200 px-3 py-1 rounded-lg shrink-0">
            <UserIcon className="w-3.5 h-3.5 text-brand-800 shrink-0" />
            <span>
              {job.vacantes} {job.vacantes === 1 ? 'vacante' : 'vacantes'}
            </span>
          </div>
        </div>

        {/* Datos clave: Ubicación, Jornada, Modalidad y Experiencia */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-zinc-500 pt-2 border-t border-zinc-100 min-w-0">
          <div className="flex items-start gap-1.5 font-medium text-zinc-700 min-w-0 max-w-full">
            <MapPinIcon className="w-4 h-4 text-brand-800 shrink-0 mt-0.5" />
            <span className="break-words">{job.ubicacion}</span>
          </div>
          <div className="flex items-start gap-1.5 text-zinc-600 min-w-0 max-w-full">
            <ClockIcon className="w-4 h-4 text-zinc-400 shrink-0 mt-0.5" />
            <span className="break-words">{job.tipo_jornada}</span>
          </div>
          {job.modalidad_trabajo && (
            <div className="flex items-center gap-1.5 text-brand-900 font-semibold bg-brand-50/70 border border-brand-200/60 px-2 py-0.5 rounded-md text-[11px] shrink-0">
              <span>{job.modalidad_trabajo}</span>
            </div>
          )}
          {job.experiencia_requerida && (
            <div className="flex items-start gap-1.5 text-zinc-600 min-w-0 max-w-full">
              <span className="font-semibold text-zinc-700 shrink-0">Exp:</span>
              <span className="break-words">{job.experiencia_requerida}</span>
            </div>
          )}
        </div>
      </div>

      {/* Pie de tarjeta con acción */}
      <div className="pt-3 border-t border-zinc-100 flex flex-wrap items-center justify-between gap-3">
        <span className="text-[11px] text-zinc-500 font-semibold flex items-center gap-1.5 min-w-0">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
          <span className="break-words">Intermediación municipal gratuita</span>
        </span>

        <Button
          href={`/ofertas/${job.id}`}
          size="sm"
          variant="primary"
          className="shrink-0 font-bold text-xs"
        >
          Ver y postularme →
        </Button>
      </div>
    </article>
  );
};
