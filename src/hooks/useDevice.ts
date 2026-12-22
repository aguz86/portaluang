import { useEffect, useState } from 'react';
import {
  getDeviceInfo,
  subscribeDevice,
  type DeviceInfo,
} from '../utils/device';

/**
 * Hook untuk komponen yang perlu keputusan JS (bukan hanya CSS):
 * mis. jumlah kolom grafik, menu diringkas atau tidak.
 * Untuk layout murni, utamakan atribut data-device-* + CSS agar
 * tidak ada render ulang saat resize.
 */
export function useDevice(): DeviceInfo {
  const [info, setInfo] = useState<DeviceInfo>(() => getDeviceInfo());
  useEffect(() => subscribeDevice(setInfo), []);
  return info;
}
