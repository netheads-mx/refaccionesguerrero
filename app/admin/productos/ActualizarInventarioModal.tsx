'use client'

import { useState, useRef, useCallback, useEffect, type ChangeEvent } from 'react'
import * as XLSX from 'xlsx'

// ─── Types ───────────────────────────────────────────────────────────────────

interface Sucursal { id: number; nombre: string }

interface ParsedRow {
  serie: string
  precio: number | string
  sucursales: Record<string, number | string>
}

interface ClientError {
  row: number
  errors: string[]
}

interface ServerRowResult {
  row: number
  serie: string
  status: 'ok' | 'error'
  error?: string
  updated: string[]
}

interface UploadResult {
  results: ServerRowResult[]
  summary: { total: number; updated: number; errors: number }
}

type Step = 'pick' | 'preview' | 'uploading' | 'done'

// ─── Helpers ────────────────────────────────────────────────────────────────

function parseFile(data: ArrayBuffer, sucursalNames: string[]): { rows: ParsedRow[]; headerError?: string; detectedSucursales: string[] } {
  const wb = XLSX.read(data, { type: 'array' })
  const sheet = wb.Sheets[wb.SheetNames[0]]
  if (!sheet) return { rows: [], headerError: 'El archivo no contiene hojas', detectedSucursales: [] }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' })
  if (json.length < 2) return { rows: [], headerError: 'El archivo no contiene datos (se requiere al menos una fila de encabezado y una de datos)', detectedSucursales: [] }

  const rawHeaders = (json[0] as string[]).map(h => String(h).trim())
  const lowerHeaders = rawHeaders.map(h => h.toLowerCase())

  // Find 'serie' column
  const serieAliases = ['serie', 'n° serie', 'numero serie', 'número serie', 'numero_serie']
  const serieIdx = lowerHeaders.findIndex(h => serieAliases.includes(h))
  if (serieIdx === -1) {
    return { rows: [], headerError: 'Columna "serie" no encontrada. Se requiere una columna con el número de serie.', detectedSucursales: [] }
  }

  // Find 'precio' column
  const precioAliases = ['precio', 'price', 'precio unitario', 'precio_unitario']
  const precioIdx = lowerHeaders.findIndex(h => precioAliases.includes(h))
  if (precioIdx === -1) {
    return { rows: [], headerError: 'Columna "precio" no encontrada.', detectedSucursales: [] }
  }

  // Match remaining columns to sucursal names
  const sucursalLower = new Set(sucursalNames.map(s => s.toLowerCase()))
  const sucursalCols: { idx: number; name: string }[] = []
  for (let i = 0; i < rawHeaders.length; i++) {
    if (i === serieIdx || i === precioIdx) continue
    if (sucursalLower.has(lowerHeaders[i])) {
      // Use the original sucursal name for display
      const original = sucursalNames.find(s => s.toLowerCase() === lowerHeaders[i])!
      sucursalCols.push({ idx: i, name: original })
    }
  }

  if (sucursalCols.length === 0) {
    return {
      rows: [],
      headerError: `No se encontraron columnas de sucursales. Las columnas deben coincidir con los nombres de las sucursales: ${sucursalNames.join(', ')}`,
      detectedSucursales: [],
    }
  }

  const rows: ParsedRow[] = []
  for (let i = 1; i < json.length; i++) {
    const r = json[i]
    if (!r || r.every((c: unknown) => c === '' || c == null)) continue

    const sucursales: Record<string, number | string> = {}
    for (const col of sucursalCols) {
      sucursales[col.name] = r[col.idx] ?? ''
    }

    rows.push({
      serie: String(r[serieIdx] ?? '').trim(),
      precio: r[precioIdx] ?? '',
      sucursales,
    })
  }

  return { rows, detectedSucursales: sucursalCols.map(c => c.name) }
}

function validateClient(rows: ParsedRow[]): ClientError[] {
  const errors: ClientError[] = []
  const seriesSeen = new Map<string, number>()

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    const rowNum = i + 2
    const rowErrors: string[] = []

    if (!r.serie) rowErrors.push('serie vacío')

    // Validate precio if provided
    if (r.precio !== '' && r.precio != null && Number(r.precio) !== 0) {
      const p = Number(r.precio)
      if (isNaN(p) || p < 0) rowErrors.push('precio inválido')
    }

    // Validate sucursal stock values
    for (const [name, val] of Object.entries(r.sucursales)) {
      if (val === '' || val == null || Number(val) === 0) continue
      const n = Number(val)
      if (isNaN(n) || n < 0 || !Number.isInteger(n)) {
        rowErrors.push(`stock inválido para "${name}": "${val}"`)
      }
    }

    // Duplicate serie
    if (r.serie) {
      const key = r.serie.toLowerCase()
      if (seriesSeen.has(key))
        rowErrors.push(`serie duplicada (misma que fila ${seriesSeen.get(key)})`)
      else
        seriesSeen.set(key, rowNum)
    }

    if (rowErrors.length > 0) errors.push({ row: rowNum, errors: rowErrors })
  }
  return errors
}

// ─── Icons ──────────────────────────────────────────────────────────────────

const RefreshIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
  </svg>
)
const CloseIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
  </svg>
)
const CheckIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12"/>
  </svg>
)
const AlertIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
  </svg>
)
const Spinner = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
    style={{ animation: 'spin 0.8s linear infinite' }}>
    <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
  </svg>
)
const FileIcon = () => (
  <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>
  </svg>
)

// ─── Component ──────────────────────────────────────────────────────────────

interface Props {
  open: boolean
  onClose: () => void
  onDone: () => void
}

export function ActualizarInventarioModal({ open, onClose, onDone }: Props) {
  const [step, setStep]                 = useState<Step>('pick')
  const [fileName, setFileName]         = useState('')
  const [rows, setRows]                 = useState<ParsedRow[]>([])
  const [detectedSucursales, setDetectedSucursales] = useState<string[]>([])
  const [clientErrors, setClientErrors] = useState<ClientError[]>([])
  const [headerError, setHeaderError]   = useState('')
  const [sucursales, setSucursales]     = useState<Sucursal[]>([])
  const [serverResult, setServerResult] = useState<UploadResult | null>(null)
  const [uploading, setUploading]       = useState(false)
  const [dragOver, setDragOver]         = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const fetchSucursales = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/sucursales')
      const data = await res.json()
      setSucursales(Array.isArray(data) ? data : data.data ?? [])
    } catch { /* ignore */ }
  }, [])

  useEffect(() => {
    if (open) fetchSucursales()
  }, [open, fetchSucursales])

  function reset() {
    setStep('pick')
    setFileName('')
    setRows([])
    setDetectedSucursales([])
    setClientErrors([])
    setHeaderError('')
    setServerResult(null)
  }

  if (!open) return null

  const sucursalNames = sucursales.map(s => s.nombre)

  function processFile(file: File) {
    setHeaderError('')
    setFileName(file.name)
    const reader = new FileReader()
    reader.onload = (e) => {
      const data = e.target?.result as ArrayBuffer
      const { rows: parsed, headerError: hErr, detectedSucursales: detected } = parseFile(data, sucursalNames)
      if (hErr) {
        setHeaderError(hErr)
        return
      }
      setRows(parsed)
      setDetectedSucursales(detected)
      const errs = validateClient(parsed)
      setClientErrors(errs)
      setStep('preview')
    }
    reader.readAsArrayBuffer(file)
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (file) processFile(file)
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer.files?.[0]
    if (file) processFile(file)
  }

  async function handleUpload() {
    setUploading(true)
    setStep('uploading')
    try {
      const res = await fetch('/api/admin/productos/update-inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
      })
      const data: UploadResult = await res.json()
      setServerResult(data)
      setStep('done')
    } catch {
      setStep('preview')
    } finally {
      setUploading(false)
    }
  }

  function handleClose() {
    if (step === 'done') onDone()
    reset()
    onClose()
  }

  const hasClientErrors = clientErrors.length > 0

  return (
    <>
      {/* Backdrop */}
      <div
        onClick={handleClose}
        style={{
          position: 'fixed', inset: 0, zIndex: 999,
          background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
        }}
      />

      {/* Modal */}
      <div style={{
        position: 'fixed', inset: 0, zIndex: 1000,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '24px', pointerEvents: 'none',
      }}>
        <div
          onClick={e => e.stopPropagation()}
          style={{
            pointerEvents: 'auto',
            background: '#0D1526', border: '1px solid #1C2B3F', borderRadius: '12px',
            width: '100%', maxWidth: step === 'pick' ? '560px' : '960px',
            maxHeight: '85vh', display: 'flex', flexDirection: 'column',
            transition: 'max-width 0.2s ease',
          }}
        >
          {/* Header */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '20px 24px', borderBottom: '1px solid #1C2B3F', flexShrink: 0,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <RefreshIcon />
              <h2 style={{ fontFamily: 'var(--font-syne)', fontWeight: 700, fontSize: '16px', color: '#E8EDFF', margin: 0 }}>
                Actualizar inventario
              </h2>
            </div>
            <button onClick={handleClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8896B3', padding: '4px', display: 'flex' }}>
              <CloseIcon />
            </button>
          </div>

          {/* Body */}
          <div style={{ flex: 1, overflow: 'auto', padding: '24px' }}>

            {/* ─── Step: Pick file ─── */}
            {step === 'pick' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div
                  onClick={() => fileRef.current?.click()}
                  onDragOver={e => { e.preventDefault(); setDragOver(true) }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleDrop}
                  style={{
                    border: `2px dashed ${dragOver ? '#F59E0B' : '#1C2B3F'}`,
                    borderRadius: '10px', padding: '48px 24px',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px',
                    cursor: 'pointer', transition: 'border-color 0.15s',
                    background: dragOver ? 'rgba(245,158,11,0.04)' : 'transparent',
                  }}
                >
                  <div style={{ color: dragOver ? '#F59E0B' : '#374151' }}><FileIcon /></div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#E8EDFF' }}>
                    Arrastra tu archivo aquí o haz clic para seleccionar
                  </div>
                  <div style={{ fontSize: '12px', color: '#8896B3' }}>
                    Formatos aceptados: .xlsx, .xls, .csv
                  </div>
                </div>

                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileChange}
                  style={{ display: 'none' }}
                />

                {headerError && (
                  <div style={{ padding: '12px 16px', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', borderRadius: '8px', fontSize: '13px', color: '#EF4444' }}>
                    {headerError}
                  </div>
                )}

                <div style={{ background: '#0B1121', border: '1px solid #1C2B3F', borderRadius: '8px', padding: '16px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: '#8896B3', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '10px' }}>
                    Formato requerido
                  </div>
                  <div style={{ fontSize: '12px', color: '#8896B3', marginBottom: '12px' }}>
                    El archivo debe tener una columna <code style={{ color: '#F59E0B' }}>serie</code>, una columna <code style={{ color: '#F59E0B' }}>precio</code>, y una columna por cada sucursal con su nombre exacto. Los valores vacíos o 0 no se modificarán.
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ fontSize: '12px', fontWeight: 600, color: '#8896B3', marginBottom: '4px' }}>Columnas:</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      <div style={{ fontSize: '12px', padding: '6px 10px', background: '#0D1526', borderRadius: '4px' }}>
                        <code style={{ color: '#F59E0B' }}>serie</code>
                        <span style={{ color: '#8896B3', fontSize: '11px', marginLeft: '6px' }}>N° de serie</span>
                      </div>
                      {sucursalNames.length > 0 ? sucursalNames.map(s => (
                        <div key={s} style={{ fontSize: '12px', padding: '6px 10px', background: '#0D1526', borderRadius: '4px' }}>
                          <code style={{ color: '#22C55E' }}>{s}</code>
                          <span style={{ color: '#8896B3', fontSize: '11px', marginLeft: '6px' }}>Stock</span>
                        </div>
                      )) : (
                        <div style={{ fontSize: '12px', padding: '6px 10px', color: '#374151' }}>Cargando sucursales…</div>
                      )}
                      <div style={{ fontSize: '12px', padding: '6px 10px', background: '#0D1526', borderRadius: '4px' }}>
                        <code style={{ color: '#F59E0B' }}>precio</code>
                        <span style={{ color: '#8896B3', fontSize: '11px', marginLeft: '6px' }}>Precio unitario</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ─── Step: Preview ─── */}
            {step === 'preview' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

                {/* File info */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '13px', color: '#8896B3' }}>Archivo:</span>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#E8EDFF' }}>{fileName}</span>
                  <span style={{ fontSize: '12px', color: '#374151' }}>({rows.length} fila{rows.length !== 1 ? 's' : ''})</span>
                  <button
                    onClick={() => reset()}
                    style={{ fontSize: '12px', color: '#F59E0B', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}
                  >
                    Cambiar archivo
                  </button>
                </div>

                {/* Detected sucursales */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '12px', color: '#8896B3' }}>Sucursales detectadas:</span>
                  {detectedSucursales.map(s => (
                    <span key={s} className="badge badge-success" style={{ fontSize: '11px' }}>{s}</span>
                  ))}
                </div>

                {/* Validation summary */}
                {hasClientErrors ? (
                  <div style={{ padding: '10px 14px', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', borderRadius: '8px', fontSize: '13px', color: '#EF4444', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <AlertIcon />
                    {clientErrors.length} fila{clientErrors.length !== 1 ? 's' : ''} con errores. Corrígelas en el archivo y vuelve a cargarlo.
                  </div>
                ) : (
                  <div style={{ padding: '10px 14px', background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.25)', borderRadius: '8px', fontSize: '13px', color: '#22C55E', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <CheckIcon />
                    Validación local correcta. Al actualizar se verificará que cada serie exista.
                  </div>
                )}

                {/* Preview table */}
                <div style={{ overflowX: 'auto', border: '1px solid #1C2B3F', borderRadius: '8px' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '600px' }}>
                    <thead>
                      <tr style={{ background: '#0B1121', borderBottom: '1px solid #1C2B3F' }}>
                        <th style={thStyle}>#</th>
                        <th style={thStyle}>Serie</th>
                        {detectedSucursales.map(s => (
                          <th key={s} style={{ ...thStyle, textAlign: 'right' }}>{s}</th>
                        ))}
                        <th style={{ ...thStyle, textAlign: 'right' }}>Precio</th>
                        <th style={thStyle}>Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => {
                        const rowNum = i + 2
                        const errObj = clientErrors.find(e => e.row === rowNum)
                        const hasErr = !!errObj
                        return (
                          <tr key={i} style={{ borderBottom: '1px solid #1C2B3F', background: hasErr ? 'rgba(239,68,68,0.04)' : 'transparent' }}>
                            <td style={{ ...tdStyle, color: '#374151' }}>{rowNum}</td>
                            <td style={{ ...tdStyle, color: '#E8EDFF', fontFamily: 'monospace' }}>
                              {r.serie || <span style={{ color: '#EF4444' }}>—</span>}
                            </td>
                            {detectedSucursales.map(s => {
                              const val = r.sucursales[s]
                              const isEmpty = val === '' || val == null || Number(val) === 0
                              return (
                                <td key={s} style={{ ...tdStyle, textAlign: 'right', color: isEmpty ? '#374151' : '#E8EDFF' }}>
                                  {isEmpty ? '—' : String(val)}
                                </td>
                              )
                            })}
                            <td style={{ ...tdStyle, textAlign: 'right', color: (r.precio === '' || r.precio == null || Number(r.precio) === 0) ? '#374151' : '#F59E0B', fontFamily: 'var(--font-syne)' }}>
                              {(r.precio === '' || r.precio == null || Number(r.precio) === 0) ? '—' : String(r.precio)}
                            </td>
                            <td style={tdStyle}>
                              {hasErr ? (
                                <span title={errObj.errors.join('\n')} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#EF4444', cursor: 'help' }}>
                                  <AlertIcon /> Error
                                </span>
                              ) : (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#22C55E' }}>
                                  <CheckIcon /> OK
                                </span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Error details */}
                {hasClientErrors && (
                  <details style={{ background: '#0B1121', border: '1px solid #1C2B3F', borderRadius: '8px', padding: '12px 16px' }}>
                    <summary style={{ fontSize: '12px', fontWeight: 600, color: '#EF4444', cursor: 'pointer' }}>
                      Ver detalle de errores ({clientErrors.length})
                    </summary>
                    <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {clientErrors.map(e => (
                        <div key={e.row} style={{ fontSize: '12px', color: '#8896B3' }}>
                          <strong style={{ color: '#EF4444' }}>Fila {e.row}:</strong> {e.errors.join('; ')}
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            )}

            {/* ─── Step: Uploading ─── */}
            {step === 'uploading' && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px', padding: '40px 0' }}>
                <Spinner />
                <div style={{ fontSize: '14px', color: '#E8EDFF' }}>Actualizando inventario de {rows.length} producto{rows.length !== 1 ? 's' : ''}…</div>
                <div style={{ fontSize: '12px', color: '#8896B3' }}>Verificando series y actualizando stock y precios</div>
              </div>
            )}

            {/* ─── Step: Done ─── */}
            {step === 'done' && serverResult && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* Summary */}
                <div style={{ display: 'flex', gap: '12px' }}>
                  <div style={{ flex: 1, padding: '16px', background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.25)', borderRadius: '8px', textAlign: 'center' }}>
                    <div style={{ fontFamily: 'var(--font-syne)', fontSize: '28px', fontWeight: 700, color: '#22C55E' }}>{serverResult.summary.updated}</div>
                    <div style={{ fontSize: '12px', color: '#8896B3' }}>Actualizados</div>
                  </div>
                  <div style={{ flex: 1, padding: '16px', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', borderRadius: '8px', textAlign: 'center' }}>
                    <div style={{ fontFamily: 'var(--font-syne)', fontSize: '28px', fontWeight: 700, color: '#EF4444' }}>{serverResult.summary.errors}</div>
                    <div style={{ fontSize: '12px', color: '#8896B3' }}>Errores</div>
                  </div>
                  <div style={{ flex: 1, padding: '16px', background: '#0B1121', border: '1px solid #1C2B3F', borderRadius: '8px', textAlign: 'center' }}>
                    <div style={{ fontFamily: 'var(--font-syne)', fontSize: '28px', fontWeight: 700, color: '#E8EDFF' }}>{serverResult.summary.total}</div>
                    <div style={{ fontSize: '12px', color: '#8896B3' }}>Total</div>
                  </div>
                </div>

                {/* Results table */}
                {serverResult.results.filter(r => r.status === 'error' || r.updated.length > 0).length > 0 && (
                  <div style={{ overflowX: 'auto', border: '1px solid #1C2B3F', borderRadius: '8px' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr style={{ background: '#0B1121', borderBottom: '1px solid #1C2B3F' }}>
                          {['Fila', 'Serie', 'Estado', 'Detalle'].map(h => (
                            <th key={h} style={{ padding: '8px 12px', textAlign: 'left', fontSize: '11px', fontWeight: 600, color: '#374151', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {serverResult.results.map((r, i) => {
                          if (r.status === 'ok' && r.updated.length === 0) return null
                          return (
                            <tr key={i} style={{ borderBottom: '1px solid #1C2B3F', background: r.status === 'error' ? 'rgba(239,68,68,0.04)' : 'transparent' }}>
                              <td style={{ padding: '7px 12px', fontSize: '12px', color: '#374151' }}>{r.row}</td>
                              <td style={{ padding: '7px 12px', fontSize: '12px', color: '#E8EDFF', fontFamily: 'monospace' }}>{r.serie}</td>
                              <td style={{ padding: '7px 12px' }}>
                                {r.status === 'error' ? (
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#EF4444' }}>
                                    <AlertIcon /> Error
                                  </span>
                                ) : (
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#22C55E' }}>
                                    <CheckIcon /> OK
                                  </span>
                                )}
                              </td>
                              <td style={{ padding: '7px 12px', fontSize: '12px', color: r.status === 'error' ? '#EF4444' : '#8896B3' }}>
                                {r.status === 'error' ? r.error : r.updated.join(', ')}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div style={{
            display: 'flex', justifyContent: 'flex-end', gap: '10px',
            padding: '16px 24px', borderTop: '1px solid #1C2B3F', flexShrink: 0,
          }}>
            {step === 'preview' && (
              <>
                <button onClick={handleClose} className="btn-ghost" style={{ padding: '9px 18px', fontSize: '13px' }}>
                  Cancelar
                </button>
                <button
                  onClick={handleUpload}
                  disabled={hasClientErrors || uploading}
                  className="btn-accent"
                  style={{
                    padding: '9px 24px', fontSize: '13px',
                    opacity: hasClientErrors ? 0.5 : 1,
                    cursor: hasClientErrors ? 'not-allowed' : 'pointer',
                  }}
                >
                  Actualizar {rows.length} producto{rows.length !== 1 ? 's' : ''}
                </button>
              </>
            )}
            {step === 'done' && (
              <button onClick={handleClose} className="btn-accent" style={{ padding: '9px 24px', fontSize: '13px' }}>
                Cerrar
              </button>
            )}
          </div>
        </div>
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </>
  )
}

// ─── Shared styles ──────────────────────────────────────────────────────────

const thStyle: React.CSSProperties = {
  padding: '8px 10px', textAlign: 'left', fontSize: '11px', fontWeight: 600,
  color: '#374151', textTransform: 'uppercase', letterSpacing: '0.06em', whiteSpace: 'nowrap',
}

const tdStyle: React.CSSProperties = {
  padding: '7px 10px', fontSize: '12px',
}
