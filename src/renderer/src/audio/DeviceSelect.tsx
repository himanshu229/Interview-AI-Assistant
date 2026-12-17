import { useEffect, useState } from 'react'
import { Select } from '../ui'

interface DeviceProps {
  kind: 'audioinput' | 'audiooutput'
  device: string
  onSelect: (id: string) => void
  onError: (message: string) => void
  disabled: boolean
}

export function DeviceSelect({ kind, device, onSelect, onError, disabled }: DeviceProps) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const output = kind === 'audiooutput'
  const supported = !output || 'setSinkId' in HTMLMediaElement.prototype
  useEffect(() => {
    if (!supported) return
    let mounted = true
    async function refresh() {
      try {
        const all = await navigator.mediaDevices.enumerateDevices()
        if (mounted) setDevices(all.filter((entry) =>
          entry.kind === kind && entry.deviceId && entry.deviceId !== 'default'))
      } catch {
        if (mounted) onError('Cannot list audio devices. Check device connections and OS permissions.')
      }
    }
    void refresh()
    navigator.mediaDevices.addEventListener('devicechange', refresh)
    return () => {
      mounted = false
      navigator.mediaDevices.removeEventListener('devicechange', refresh)
    }
  }, [kind, onError, supported])

  return (
    <Select aria-label={output ? 'Output device' : 'Microphone device'} value={device}
      onChange={(event) => onSelect(event.target.value)} disabled={disabled || !supported}>
      <option value="">Default {output ? 'speaker' : 'microphone'}</option>
      {device && !devices.some((entry) => entry.deviceId === device) &&
        <option value={device} disabled>Device unavailable</option>}
      {devices.map((entry, index) => (
        <option key={entry.deviceId} value={entry.deviceId}>{entry.label || `Device ${index + 1}`}</option>
      ))}
    </Select>
  )
}
