if (process.platform === 'win32' && process.env.OMNI_ELECTRON !== '1') {
  process.argv.push('--debug')
  await import('./package.mjs')
}
