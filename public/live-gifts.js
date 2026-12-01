(() => {
 const total = document.getElementById('live-gifts-total')
 const activity = document.getElementById('live-gifts-activity')
 const toggle = document.getElementById('live-gifts-toggle')
 const status = document.getElementById('live-gifts-status')
 let paused = false
 let stopped = false
 let timer
 let current
 let shownSummary = total.innerHTML
 let shownActivity = activity.innerHTML
 const interval = 5000
 const schedule = () => { timer = setTimeout(refresh, interval) }

 async function refresh() {
  if (paused || stopped) return
  if (document.hidden || activity.contains(document.activeElement)) {
   schedule()
   return
  }
  const request = new AbortController()
  current = request
  try {
   const response = await fetch('/app/gifts/live?snapshot=1', {
    redirect: 'manual',
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
   })
   if (response.type === 'opaqueredirect' || response.status === 401 || response.status === 403) {
    stopped = true
    total.replaceChildren()
    activity.replaceChildren()
    toggle.hidden = true
    status.textContent = 'Access changed. Reload the page to continue.'
    return
   }
   if (!response.ok) throw new Error('Snapshot unavailable')
   const snapshot = await response.json()
   if (request.signal.aborted || activity.contains(document.activeElement)) return
   if (shownSummary !== snapshot.summary) {
    shownSummary = snapshot.summary
    total.innerHTML = shownSummary
   }
   if (shownActivity !== snapshot.activity) {
    shownActivity = snapshot.activity
    activity.innerHTML = shownActivity
   }
   status.textContent = ''
  } catch {
   if (!request.signal.aborted) status.textContent = 'Could not refresh gifts. Retrying…'
  } finally {
   if (current === request && !paused && !stopped) schedule()
  }
 }

 toggle.hidden = false
 toggle.addEventListener('click', () => {
  paused = !paused
  toggle.textContent = paused ? 'Resume live updates' : 'Pause live updates'
  status.textContent = paused ? 'Live updates paused.' : ''
  if (paused) {
   clearTimeout(timer)
   current?.abort()
   current = undefined
  } else {
   refresh()
  }
 })
 schedule()
})()
