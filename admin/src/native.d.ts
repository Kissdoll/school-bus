interface Window {
  uni: { postMessage: (message: { data: { action: string } }) => void }
}
