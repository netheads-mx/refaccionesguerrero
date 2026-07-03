'use client'

import { useState, useEffect, useCallback } from 'react'

interface Traspaso {
  id: number
  cantidad: number
  estatus: 'pendiente' | 'aprobado' | 'completado' | 'rechazado'
  nota: string | null
  creadoEn: string
  actualizadoEn: string | null
  producto: { id: number; nombre: string; numeroSerie: string; marca: string | null; modelo: string | null }
  sucursalOrigen: { id: number; nombre: string }
  sucursalDestino: { id: number; nombre: string }
  solicitadoPor: { id: number; nombre: string; apellido: string }
  aprobadoPor: { id: number; nombre: string; apellido: string } | null
}

const ESTATUS_CONFIG: Record<string, { label: string; bg: string; color: string; border: string }> = {
  pendiente:  { label: 'Pendiente',        bg: 'rgba(245,158,11,0.12)', color: '#F59E0B', border: 'rgba(245,158,11,0.35)' },
  aprobado:   { label: 'Aprobado (en preparación)', bg: 'rgba(59,130,246,0.12)',  color: '#3B82F6', border: 'rgba(59,130,246,0.35)' },
  completado: { label: 'Completado',     bg: 'rgba(34,197,94,0.12)',  color: '#22C55E', border: 'rgba(34,197,94,0.35)' },
  rechazado:  { label: 'Rechazado',      bg: 'rgba(239,68,68,0.12)',  color: '#EF4444', border: 'rgba(239,68,68,0.35)' },
}

const fmtDate = (s: string) =>
  new Date(s).toLocaleString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export default function TraspasosPage() {
  const [traspasos, setTraspasos] = useState<Traspaso[]>([])
  const [total, setTotal]         = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [page, setPage]           = useState(1)
  const [loading, setLoading]     = useState(true)
  const [filter, setFilter]       = useState('')
  const [processing, setProcessing] = useState<number | null>(null)

  const load = useCallback(async (p = page) => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ page: String(p), limit: '20' })
      if (filter) params.set('estatus', filter)
      const res = await fetch(`/api/admin/traspasos?${params}`)
      const json = await res.json()
      if (res.ok) {
        setTraspasos(json.data)
        setTotal(json.total)
        setTotalPages(json.totalPages)
        setPage(p)
      }
    } catch {
      // ignore
    } finally {
      setLoading(false)
    }
  }, [page, filter])

  useEffect(() => { load(1) }, [filter]) // eslint-disable-line
  useEffect(() => { load(page) }, [page]) // eslint-disable-line

  async function handleAction(id: number, estatus: 'aprobado' | 'rechazado') {
    setProcessing(id)
    try {
      const res = await fetch(`/api/admin/traspasos/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estatus }),
      })
      if (res.ok) {
        load(page)
      } else {
        const data = await res.json()
        alert(data.error || 'Error al procesar')
      }
    } catch {
      alert('Error de red')
    } finally {
      setProcessing(null)
    }
  }

  const pending = traspasos.filter(t => t.estatus === 'pendiente').length

  return (
    <div style={{ padding: '32px', maxWidth: '1300px' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '28px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-syne)', fontWeight: 800, fontSize: '26px', color: '#E8EDFF', margin: 0 }}>
            Traspasos
          </h1>
          <p style={{ color: '#8896B3', fontSize: '14px', margin: '4px 0 0' }}>
            {total} traspaso{total !== 1 ? 's' : ''} registrado{total !== 1 ? 's' : ''}
            {pending > 0 && <span style={{ color: '#F59E0B', fontWeight: 600 }}> · {pending} pendiente{pending !== 1 ? 's' : ''}</span>}
          </p>
        </div>
      </div>

      {/* Filter */}
      <div className="card" style={{ padding: '14px 16px', marginBottom: '16px', display: 'flex', gap: '10px', alignItems: 'center' }}>
        <label style={{ fontSize: '11px', color: '#8896B3', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Estatus</label>
        <select className="input-base" style={{ width: '180px' }} value={filter} onChange={e => { setFilter(e.target.value); setPage(1) }}>
          <option value="">Todos</option>
          <option value="pendiente">Pendiente</option>
          <option value="aprobado">Aprobado (en preparación)</option>
          <option value="completado">Completado</option>
          <option value="rechazado">Rechazado</option>
        </select>
        {filter && (
          <button className="btn-ghost" style={{ fontSize: '12px' }} onClick={() => { setFilter(''); setPage(1) }}>
            Limpiar
          </button>
        )}
      </div>

      {/* Table */}
      <div className="card" style={{ overflow: 'hidden' }}>
        {loading ? (
          <div style={{ padding: '60px', textAlign: 'center', color: '#8896B3' }}>Cargando…</div>
        ) : traspasos.length === 0 ? (
          <div style={{ padding: '60px', textAlign: 'center', color: '#8896B3' }}>No se encontraron traspasos.</div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #1C2B3F' }}>
                {['#', 'Fecha', 'Producto', 'Cant.', 'Origen', 'Destino', 'Solicitado por', 'Estatus', 'Acciones'].map(h => (
                  <th key={h} style={{ padding: '12px 16px', textAlign: 'left', fontSize: '11px', color: '#8896B3', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 600, whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {traspasos.map(t => {
                const cfg = ESTATUS_CONFIG[t.estatus]
                return (
                  <tr key={t.id} className="table-row" style={{ borderBottom: '1px solid #1C2B3F' }}>
                    <td style={{ padding: '13px 16px', fontSize: '12px', color: '#8896B3' }}>#{t.id}</td>
                    <td style={{ padding: '13px 16px', fontSize: '13px', color: '#E8EDFF', whiteSpace: 'nowrap' }}>{fmtDate(t.creadoEn)}</td>
                    <td style={{ padding: '13px 16px' }}>
                      <div style={{ fontSize: '13px', color: '#E8EDFF', fontWeight: 600 }}>{t.producto.nombre}</div>
                      <div style={{ fontSize: '11px', color: '#8896B3' }}>
                        SN: {t.producto.numeroSerie}
                        {t.producto.marca && ` · ${t.producto.marca}`}
                        {t.producto.modelo && ` ${t.producto.modelo}`}
                      </div>
                      {t.nota && <div style={{ fontSize: '11px', color: '#6B7280', marginTop: '2px', fontStyle: 'italic' }}>{t.nota}</div>}
                    </td>
                    <td style={{ padding: '13px 16px', fontSize: '13px', color: '#E8EDFF', textAlign: 'center', fontWeight: 600 }}>{t.cantidad}</td>
                    <td style={{ padding: '13px 16px', fontSize: '13px', color: '#8896B3' }}>{t.sucursalOrigen.nombre}</td>
                    <td style={{ padding: '13px 16px', fontSize: '13px', color: '#8896B3' }}>{t.sucursalDestino.nombre}</td>
                    <td style={{ padding: '13px 16px', fontSize: '13px', color: '#8896B3' }}>{t.solicitadoPor.nombre} {t.solicitadoPor.apellido}</td>
                    <td style={{ padding: '13px 16px' }}>
                      <span style={{
                        fontSize: '11px', fontWeight: 600, padding: '3px 10px', borderRadius: '999px',
                        background: cfg.bg, color: cfg.color, border: `1px solid ${cfg.border}`,
                      }}>
                        {cfg.label}
                      </span>
                      {t.aprobadoPor && (
                        <div style={{ fontSize: '10px', color: '#6B7280', marginTop: '4px' }}>
                          por {t.aprobadoPor.nombre} {t.aprobadoPor.apellido}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '13px 16px' }}>
                      {t.estatus === 'pendiente' ? (
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            className="btn-accent"
                            style={{ fontSize: '11px', padding: '5px 12px' }}
                            disabled={processing === t.id}
                            onClick={() => handleAction(t.id, 'aprobado')}
                          >
                            {processing === t.id ? '…' : 'Aprobar'}
                          </button>
                          <button
                            className="btn-ghost"
                            style={{ fontSize: '11px', padding: '5px 12px', color: '#EF4444' }}
                            disabled={processing === t.id}
                            onClick={() => handleAction(t.id, 'rechazado')}
                          >
                            Rechazar
                          </button>
                        </div>
                      ) : (
                        <span style={{ fontSize: '11px', color: '#4B5563' }}>—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '20px' }}>
          <span style={{ fontSize: '13px', color: '#8896B3' }}>{total} traspaso{total !== 1 ? 's' : ''}</span>
          <div style={{ display: 'flex', gap: '4px' }}>
            <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}
              style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #1C2B3F', background: 'transparent', color: page === 1 ? '#2A3A54' : '#8896B3', cursor: page === 1 ? 'default' : 'pointer', fontSize: '13px' }}>‹</button>
            {Array.from({ length: totalPages }, (_, i) => i + 1).map(p => (
              <button key={p} onClick={() => setPage(p)}
                style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid', background: p === page ? 'rgba(245,158,11,0.15)' : 'transparent', borderColor: p === page ? '#F59E0B' : '#1C2B3F', color: p === page ? '#F59E0B' : '#8896B3', cursor: p === page ? 'default' : 'pointer', fontSize: '13px', fontWeight: p === page ? 700 : 400, minWidth: '34px' }}>{p}</button>
            ))}
            <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages}
              style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #1C2B3F', background: 'transparent', color: page === totalPages ? '#2A3A54' : '#8896B3', cursor: page === totalPages ? 'default' : 'pointer', fontSize: '13px' }}>›</button>
          </div>
        </div>
      )}
    </div>
  )
}
