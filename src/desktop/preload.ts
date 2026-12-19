import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge } from '../shared'
const bridge: Bridge = {
  state: () => ipcRenderer.invoke('state'),
  act: async (type, data) => {
    const result = await ipcRenderer.invoke('act', type, data)
    if (!result.ok) throw Error(result.error)
    return result.value
  },
  onChange(fn) {
    const callback = () => fn()
    ipcRenderer.on('change', callback)
    return () => {
      ipcRenderer.removeListener('change', callback)
    }
  },
}
contextBridge.exposeInMainWorld('omni', bridge)
