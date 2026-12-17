import { useEffect, useState } from 'react'
import { Select } from '../ui'

interface DeviceSelectProps {
  device: string
  onSelect: (id: string) => void
  onError: (message: string) => void
  disabled: boolean
}

export function DeviceSelect({ device, onSelect, onError, disabled }: DeviceSelectProps) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])

  useEffect(() => {
    let mounted = true
    async function refresh() {
      try {
        const all = await navigator.mediaDevices.enumerateDevices()
        if (mounted) setDevices(all.filter((entry) =>
          entry.kind === 'audioinput' && entry.deviceId && entry.deviceId !== 'default'))
      } catch {
        if (mounted) onError('Cannot list microphone devices. Check device connections and OS permissions.')
      }
    }
    void refresh()
    navigator.mediaDevices.addEventListener('devicechange', refresh)
    return () => {
      mounted = false
      navigator.mediaDevices.removeEventListener('devicechange', refresh)
    }
  }, [onError])

  return (
    <Select aria-label="Microphone device" value={device}
      onChange={(event) => onSelect(event.target.value)} disabled={disabled}>
      <option value="">Default microphone</option>
      {device && !devices.some((entry) => entry.deviceId === device) &&
        <option value={device} disabled>Saved device unavailable</option>}
      {devices.map((entry, index) => (
        <option key={entry.deviceId} value={entry.deviceId}>{entry.label || `Microphone ${index + 1}`}</option>
      ))}
    </Select>
  )
}
