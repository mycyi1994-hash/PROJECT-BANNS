// Consume before any navigation layer pushes history so returning home stays there on reload.
export function clearOfficeShortcut() {
  const url = new URL(location.href)
  if (url.searchParams.get('office') !== '1' || !/^https?:$/.test(url.protocol)) return
  url.searchParams.delete('office')
  try {
    history.replaceState(history.state, '', url.href)
  } catch {
    // An embedded document can prohibit history access.
  }
}
