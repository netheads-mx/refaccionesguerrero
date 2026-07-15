'use client'

import { useState, useEffect, useCallback } from 'react'

export default function ConfiguracionPage() {
  const [maxDescuento, setMaxDescuento] = useState('')
  const [savedValue, setSavedValue] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const fetchConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/configuracion')
      const json = await res.json()
      if (res.ok) {
        const desc = json.data?.find((c: { clave: string; valor: string }) => c.clave === 'max_descuento_porcentaje')
        if (desc) {
          setMaxDescuento(desc.valor)
          setSavedValue(desc.valor)
        }
      }
    } catch { /* ignore */ } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchConfig() }, [fetchConfig])

  async function handleSave() {
    const num = parseFloat(maxDescuento)
    if (isNaN(num) || num < 0 || num > 100) {
      setMessage({ type: 'error', text: 'El valor debe estar entre 0 y 100' })
      return
    }

    setSaving(true)
    setMessage(null)
    try {
      const res = await fetch('/api/admin/configuracion', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clave: 'max_descuento_porcentaje', valor: String(num) }),
      })
      const json = await res.json()
      if (!res.ok) {
        setMessage({ type: 'error', text: json.error || 'Error al guardar' })
        return
      }
      setSavedValue(String(num))
      setMessage({ type: 'success', text: 'Configuración guardada correctamente' })
    } catch {
      setMessage({ type: 'error', text: 'Error de conexión' })
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '300px', color: '#888888' }}>
        Cargando configuración...
      </div>
    )
  }

  const hasChanges = maxDescuento !== savedValue

  return (
    <div style={{ maxWidth: '640px' }}>
      <div style={{ marginBottom: '32px' }}>
        <h1 style={{ fontFamily: 'var(--font-syne)', fontWeight: 700, fontSize: '22px', color: '#F0F0F0', marginBottom: '6px' }}>
          Configuración
        </h1>
        <p style={{ fontSize: '13px', color: '#888888' }}>
          Ajustes generales del sistema
        </p>
      </div>

      {/* Discount section */}
      <div
        style={{
          background: '#111111',
          border: '1px solid #282828',
          borderRadius: '6px',
          padding: '24px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
          <div style={{
            width: '32px', height: '32px', borderRadius: '6px',
            background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.25)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#F59E0B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="19" y1="5" x2="5" y2="19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>
            </svg>
          </div>
          <div>
            <h2 style={{ fontSize: '15px', fontWeight: 600, color: '#F0F0F0' }}>Descuento máximo</h2>
            <p style={{ fontSize: '12px', color: '#888888', marginTop: '2px' }}>
              Porcentaje máximo de descuento que se puede aplicar en el punto de venta
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ position: 'relative', width: '140px' }}>
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              value={maxDescuento}
              onChange={(e) => { setMaxDescuento(e.target.value); setMessage(null) }}
              className="input-base"
              style={{ paddingRight: '28px', fontFamily: 'var(--font-syne)', fontWeight: 700, fontSize: '18px' }}
            />
            <span style={{ position: 'absolute', right: '14px', top: '50%', transform: 'translateY(-50%)', color: '#888888', fontSize: '14px', fontWeight: 600, pointerEvents: 'none' }}>%</span>
          </div>
          <button
            onClick={handleSave}
            disabled={saving || !hasChanges}
            className="btn-accent"
            style={{ padding: '10px 20px', fontSize: '13px', opacity: hasChanges ? 1 : 0.5 }}
          >
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>

        {message && (
          <div style={{
            marginTop: '12px',
            padding: '10px 14px',
            borderRadius: '6px',
            fontSize: '13px',
            background: message.type === 'success' ? 'rgba(34,197,94,0.08)' : 'rgba(239,68,68,0.08)',
            border: `1px solid ${message.type === 'success' ? 'rgba(34,197,94,0.25)' : 'rgba(239,68,68,0.25)'}`,
            color: message.type === 'success' ? '#22C55E' : '#EF4444',
          }}>
            {message.text}
          </div>
        )}

        <p style={{ fontSize: '11px', color: '#666666', marginTop: '14px' }}>
          Este valor limita el descuento máximo que los cajeros pueden aplicar al momento de la venta. Valor permitido: 0% a 100%.
        </p>
      </div>
    </div>
  )
}
