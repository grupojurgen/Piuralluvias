import { ETIQUETAS_CATEGORIA, ETIQUETAS_SARE } from '../../shared/constantes.ts';
import { formatearHoraCortaLT, formatearHoraDual } from '../../shared/geo.ts';
import type {
  CuencaEvaluada,
  NivelIRA,
  PuntoGrillaEstado,
  ReporteCiudadano,
} from '../../shared/tipos.ts';

const COLOR_NIVEL: Record<NivelIRA, string> = {
  bajo: '#34D399',
  moderado: '#FACC15',
  alto: '#FB923C',
  critico: '#F43F5E',
  sin_datos: '#94A3B8',
};

function crearTexto(tag: keyof HTMLElementTagNameMap, texto: string, clase: string): HTMLElement {
  const el = document.createElement(tag);
  el.textContent = texto;
  el.className = clase;
  return el;
}

function crearFilaDato(etiqueta: string, valor: string): HTMLElement {
  const fila = document.createElement('div');
  fila.className = 'flex items-center justify-between gap-2 text-xs py-0.5';
  fila.appendChild(crearTexto('span', etiqueta, 'text-[#9FB0C8]'));
  fila.appendChild(crearTexto('span', valor, 'font-mono text-[#E6EDF7] tabular-nums text-right'));
  return fila;
}

/**
 * Construye el DOM de popup para una zona inundable usando exclusivamente textContent/createElement.
 * Jamás usa innerHTML ni setHTML (anti-XSS por diseño).
 */
export function crearPopupCuencaDOM(cuenca: CuencaEvaluada, horaDatoUtc: string | null): HTMLElement {
  const root = document.createElement('div');
  root.className = 'space-y-2 text-[#E6EDF7]';

  const header = document.createElement('div');
  header.className = 'flex items-start justify-between gap-2';

  const tituloWrap = document.createElement('div');
  tituloWrap.appendChild(crearTexto('div', cuenca.nombre, 'text-sm font-semibold leading-tight'));
  tituloWrap.appendChild(
    crearTexto('div', `${cuenca.distrito} · ${cuenca.referencia}`, 'text-[11px] text-[#9FB0C8] mt-0.5')
  );
  header.appendChild(tituloWrap);

  const badge = document.createElement('span');
  badge.className = 'shrink-0 rounded px-1.5 py-0.5 text-xs font-mono font-bold tabular-nums';
  badge.style.backgroundColor = COLOR_NIVEL[cuenca.ira.nivel];
  badge.style.color = '#0B1220';
  badge.textContent = `${cuenca.ira.icono} ${cuenca.ira.ira !== null ? `${cuenca.ira.ira}/100` : '—'}`;
  header.appendChild(badge);
  root.appendChild(header);

  root.appendChild(
    crearTexto(
      'p',
      cuenca.texto_claro,
      'text-xs leading-snug text-[#E6EDF7] bg-[#0B1220] rounded-lg p-2 border border-[#26344A]'
    )
  );

  const met = cuenca.metricas;
  const grid = document.createElement('div');
  grid.className = 'border-t border-[#26344A] pt-1.5';
  grid.appendChild(crearFilaDato('Riesgo de aniego', `${cuenca.ira.icono} ${cuenca.ira.etiqueta}`));
  grid.appendChild(
    crearFilaDato(
      'Lluvia actual',
      met?.intensidad_mmh !== null && met?.intensidad_mmh !== undefined
        ? `${met.intensidad_mmh.toFixed(1)} mm/h`
        : '—'
    )
  );
  grid.appendChild(
    crearFilaDato(
      'Última 1 h / 6 h',
      met && met.a1_mm !== null && met.a6_mm !== null
        ? `${met.a1_mm.toFixed(1)} / ${met.a6_mm.toFixed(1)} mm`
        : '—'
    )
  );
  grid.appendChild(
    crearFilaDato(
      'Últimas 24 h / 3 días',
      met && met.a24_mm !== null && met.a72_mm !== null
        ? `${met.a24_mm.toFixed(1)} / ${met.a72_mm.toFixed(1)} mm`
        : '—'
    )
  );
  if (cuenca.sare_estado !== 'por_verificar') {
    grid.appendChild(crearFilaDato('Drenaje', ETIQUETAS_SARE[cuenca.sare_estado]));
  }
  grid.appendChild(crearFilaDato('Llegada de lluvia', cuenca.eta.mensaje));
  root.appendChild(grid);

  const pie = document.createElement('div');
  pie.className = 'text-[10px] text-[#9FB0C8] border-t border-[#26344A] pt-1.5 space-y-0.5';
  if (cuenca.geometria_origen === 'osm_poligono') {
    pie.appendChild(crearTexto('div', 'Área urbana de referencia (OpenStreetMap).', ''));
  }
  pie.appendChild(crearTexto('div', `Actualizado: ${formatearHoraDual(horaDatoUtc)}`, 'font-mono'));
  root.appendChild(pie);

  return root;
}

export function crearPopupPuntoModeloDOM(punto: PuntoGrillaEstado, horaDatoUtc: string | null): HTMLElement {
  const root = document.createElement('div');
  root.className = 'space-y-2 text-[#E6EDF7]';

  root.appendChild(crearTexto('div', `${punto.nombre} · Pronóstico local`, 'text-sm font-semibold'));

  const m = punto.metricas;
  const grid = document.createElement('div');
  grid.className = 'border-t border-[#26344A] pt-1.5';
  grid.appendChild(
    crearFilaDato(
      'Lluvia actual estimada',
      m.intensidad_mmh !== null ? `${m.intensidad_mmh.toFixed(1)} mm/h` : 'Sin datos'
    )
  );
  grid.appendChild(
    crearFilaDato(
      'Acumulado 1 h / 6 h',
      m.a1_mm !== null && m.a6_mm !== null ? `${m.a1_mm.toFixed(1)} / ${m.a6_mm.toFixed(1)} mm` : '—'
    )
  );
  grid.appendChild(
    crearFilaDato(
      'Acumulado 24 h / 3 días',
      m.a24_mm !== null && m.a72_mm !== null ? `${m.a24_mm.toFixed(1)} / ${m.a72_mm.toFixed(1)} mm` : '—'
    )
  );
  grid.appendChild(
    crearFilaDato(
      'Viento en superficie',
      m.viento_10m_kmh !== null ? `${m.viento_10m_kmh.toFixed(0)} km/h` : '—'
    )
  );
  grid.appendChild(
    crearFilaDato(
      'Movimiento de nubes',
      m.viento_700hpa_kmh !== null ? `${m.viento_700hpa_kmh.toFixed(0)} km/h` : '—'
    )
  );
  root.appendChild(grid);

  if (punto.comparte_celda_con.length > 0) {
    root.appendChild(
      crearTexto(
        'div',
        `Comparte zona de pronóstico con: ${punto.comparte_celda_con.join(', ')}.`,
        'text-[11px] text-[#FACC15]'
      )
    );
  }

  root.appendChild(
    crearTexto(
      'div',
      `Estimado por modelo · ${formatearHoraDual(horaDatoUtc)}`,
      'text-[10px] font-mono text-[#9FB0C8] border-t border-[#26344A] pt-1'
    )
  );

  return root;
}

export function crearPopupReporteDOM(
  reporte: ReporteCiudadano,
  confirmacionesHabilitadas: boolean,
  onConfirmar: (id: string) => Promise<{ ok: boolean; mensaje?: string }>
): HTMLElement {
  const root = document.createElement('div');
  root.className = 'space-y-2 text-[#E6EDF7]';

  const header = document.createElement('div');
  header.className = 'flex items-center justify-between gap-2';
  header.appendChild(crearTexto('div', ETIQUETAS_CATEGORIA[reporte.categoria], 'text-sm font-semibold'));

  const estadoTxt =
    reporte.confirmaciones >= 2
      ? 'Confirmado por vecinos'
      : reporte.confirmaciones === 1
        ? '1 vecino confirma'
        : 'Sin confirmar';
  const badge = crearTexto(
    'span',
    estadoTxt,
    'text-[10px] px-1.5 py-0.5 rounded font-medium bg-[#0B1220] border border-[#26344A] text-[#38BDF8]'
  );
  header.appendChild(badge);
  root.appendChild(header);

  if (reporte.nota) {
    root.appendChild(
      crearTexto(
        'p',
        reporte.nota,
        'text-xs text-[#E6EDF7] bg-[#0B1220] rounded p-2 border border-[#26344A]'
      )
    );
  }

  const meta = document.createElement('div');
  meta.className = 'border-t border-[#26344A] pt-1';
  meta.appendChild(crearFilaDato('Reportado a las', formatearHoraCortaLT(reporte.creado_en)));
  meta.appendChild(crearFilaDato('Visible hasta', formatearHoraCortaLT(reporte.expira_en)));
  meta.appendChild(crearFilaDato('Zona aprox.', `${reporte.lat.toFixed(3)}, ${reporte.lon.toFixed(3)}`));
  root.appendChild(meta);

  if (confirmacionesHabilitadas) {
    const feedback = crearTexto('div', '', 'text-[11px] min-h-[14px]');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = `Yo también lo veo (${reporte.confirmaciones})`;
    btn.className =
      'w-full mt-1 rounded-lg bg-[#38BDF8] text-[#0B1220] font-semibold text-xs py-2 px-3 hover:brightness-110 transition cursor-pointer';

    btn.addEventListener('click', () => {
      btn.disabled = true;
      btn.textContent = 'Enviando...';
      void onConfirmar(reporte.id).then((res) => {
        if (res.ok) {
          feedback.textContent = 'Gracias. Tu confirmación ayuda a otros vecinos.';
          feedback.className = 'text-[11px] text-[#34D399]';
          btn.textContent = 'Confirmado';
        } else {
          feedback.textContent = res.mensaje ?? 'No se pudo registrar la confirmación.';
          feedback.className = 'text-[11px] text-[#FB923C]';
          btn.disabled = false;
          btn.textContent = `Yo también lo veo (${reporte.confirmaciones})`;
        }
      });
    });

    root.appendChild(btn);
    root.appendChild(feedback);
  }

  return root;
}
