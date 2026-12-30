import { useCallback, useEffect, useRef, useState } from 'react'

export interface UpdateInfo {
  ok: boolean
  currentVersion: string
  latestVersion?: string
  hasUpdate?: boolean
  releaseName?: string
  releaseNotes?: string
  publishedAt?: string | null
  htmlUrl?: string
  assetName?: string | null
  assetUrl?: string | null
  assetSize?: number
  sha256?: string | null
  error?: string
}

export interface UpdateProgress {
  phase: 'downloading' | 'installing'
  percent: number
  downloadedMB: number
  totalMB: number
  verified?: boolean
}

const APP_VERSION = '7.4.0'
const REPO_LATEST_API = 'https://api.github.com/repos/Niss54/Cad-Lab/releases/latest'

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0)
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1
    if ((pa[i] || 0) < (pb[i] || 0)) return -1
  }
  return 0
}

export default function UpdateButton({ desktop }: { desktop: boolean }) {
  const [open, setOpen] = useState(false)
  const [checking, setChecking] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [info, setInfo] = useState<UpdateInfo | null>(null)
  const [progress, setProgress] = useState<UpdateProgress | null>(null)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const wrapRef = useRef<HTMLDivElement | null>(null)

  const currentVersion = window.cadDesktop?.version || APP_VERSION

  const runCheck = useCallback(async () => {
    setChecking(true)
    setStatusMsg(null)
    try {
      if (desktop && window.cadDesktop?.checkUpdate) {
        const res = await window.cadDesktop.checkUpdate()
        setInfo(res)
      } else {
        const resp = await fetch(REPO_LATEST_API, { headers: { Accept: 'application/vnd.github+json' } })
        if (!resp.ok) throw new Error(`GitHub API HTTP ${resp.status}`)
        const rel = await resp.json()
        const latestVersion = String(rel.tag_name || '').replace(/^v/i, '') || currentVersion
        const assets = Array.isArray(rel.assets) ? rel.assets : []
        const exe = assets.find((a: { name?: string }) => /\.exe$/i.test(a.name || '') && !/blockmap/i.test(a.name || ''))
        setInfo({
          ok: true,
          currentVersion,
          latestVersion,
          hasUpdate: compareSemver(latestVersion, currentVersion) > 0,
          releaseName: rel.name || `v${latestVersion}`,
          releaseNotes: rel.body || '',
          publishedAt: rel.published_at || null,
          htmlUrl: rel.html_url || 'https://github.com/Niss54/Cad-Lab/releases',
          assetName: exe?.name || null,
          assetUrl: exe?.browser_download_url || null,
          assetSize: exe ? Number(exe.size) || 0 : 0,
        })
      }
    } catch (err) {
      setInfo({ ok: false, currentVersion, error: err instanceof Error ? err.message : 'Unable to check updates' })
    } finally {
      setChecking(false)
    }
  }, [desktop, currentVersion])

  // Silent background check shortly after launch (never blocks UI)
  useEffect(() => {
    const t = window.setTimeout(() => {
      void runCheck()
    }, 3500)
    return () => window.clearTimeout(t)
  }, [runCheck])

  // Subscribe to Electron live download progress
  useEffect(() => {
    if (!desktop || !window.cadDesktop?.onUpdateProgress) return
    return window.cadDesktop.onUpdateProgress((p) => {
      setProgress(p)
      if (p.phase === 'installing') {
        setStatusMsg(p.verified ? 'SHA-256 verified! Installing & restarting…' : 'Installer launched — restarting…')
      }
    })
  }, [desktop])

  // Close popover on outside click or Escape
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const handleInstall = async () => {
    if (desktop && window.cadDesktop?.downloadAndInstallUpdate) {
      setInstalling(true)
      setStatusMsg('Downloading latest update…')
      const res = await window.cadDesktop.downloadAndInstallUpdate()
      if (!res.ok) {
        setInstalling(false)
        setStatusMsg(res.error || 'Update failed — try Release page.')
      }
      return
    }
    if (info?.assetUrl) {
      window.open(info.assetUrl, '_blank', 'noopener,noreferrer')
    } else if (info?.htmlUrl) {
      window.open(info.htmlUrl, '_blank', 'noopener,noreferrer')
    }
  }

  const hasUpdate = Boolean(info?.ok && info.hasUpdate)

  return (
    <div ref={wrapRef} className="relative" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v)
          if (!open && !info) void runCheck()
        }}
        title={hasUpdate ? `Update available: v${info?.latestVersion}` : `Check for updates (v${currentVersion})`}
        className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition ${
          hasUpdate
            ? 'border-[#3b82f6] bg-[#1d4ed8]/25 text-[#93c5fd] shadow-[0_0_10px_rgba(59,130,246,0.35)] hover:bg-[#1d4ed8]/40 hover:text-white'
            : 'border-[#2c3445] bg-[#151a24] text-[#cbd5e1] hover:border-[#475569] hover:text-white'
        }`}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${hasUpdate ? 'animate-pulse bg-[#38bdf8]' : checking ? 'bg-[#facc15]' : 'bg-[#4ade80]'}`} />
        <span>{hasUpdate ? `Update v${info?.latestVersion}` : 'Update'}</span>
      </button>

      {open && (
        <div className="absolute right-0 top-7 z-50 w-72 max-w-[calc(100vw-16px)] rounded-lg border border-[#32405a] bg-[#121722] p-3 text-[11px] text-[#e2e8f0] shadow-2xl">
          <div className="mb-2 flex items-center justify-between">
            <div>
              <div className="font-semibold text-white">Cad-Lab 2026 Updates</div>
              <div className="text-[10px] text-[#94a3b8]">
                Installed: <span className="font-mono text-[#cbd5e1]">v{currentVersion}</span>
                {info?.latestVersion && (
                  <> · Latest: <span className="font-mono text-[#93c5fd]">v{info.latestVersion}</span></>
                )}
              </div>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="text-[#8892a6] hover:text-white">×</button>
          </div>

          {checking && !info && (
            <div className="rounded border border-[#242c3c] bg-[#0c1017] p-2 text-[10px] text-[#94a3b8]">
              Checking GitHub Releases…
            </div>
          )}

          {info && !info.ok && (
            <div className="rounded border border-[#7f1d1d] bg-[#2a1215] p-2 text-[10px] text-[#fca5a5]">
              {info.error}
            </div>
          )}

          {info?.ok && (
            <div className="space-y-2">
              <div className={`rounded border px-2 py-1.5 text-[10.5px] ${
                hasUpdate
                  ? 'border-[#1d4ed8]/60 bg-[#172554]/50 text-[#bfdbfe]'
                  : 'border-[#14532d]/60 bg-[#052e16]/50 text-[#86efac]'
              }`}>
                {hasUpdate
                  ? `New version v${info.latestVersion} ready (${((info.assetSize || 0) / 1048576).toFixed(1)} MB)`
                  : `You're up to date (v${currentVersion}).`}
              </div>

              {info.releaseNotes && (
                <div className="max-h-24 overflow-y-auto rounded border border-[#242c3c] bg-[#0b0f17] p-2 text-[10px] leading-snug text-[#cbd5e1]">
                  <div className="mb-1 text-[9.5px] font-semibold uppercase tracking-wide text-[#94a3b8]">
                    Recent Changes ({info.releaseName})
                  </div>
                  <div className="whitespace-pre-wrap">{info.releaseNotes}</div>
                </div>
              )}

              {progress && (
                <div className="space-y-1">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1e2636]">
                    <div
                      className="h-full bg-[#3b82f6] transition-all"
                      style={{ width: `${Math.max(4, progress.percent)}%` }}
                    />
                  </div>
                  <div className="flex justify-between font-mono text-[9.5px] text-[#93c5fd]">
                    <span>{progress.phase === 'installing' ? 'Installing…' : `${progress.percent}%`}</span>
                    <span>{progress.downloadedMB} / {progress.totalMB} MB</span>
                  </div>
                </div>
              )}

              {statusMsg && <div className="text-[10px] text-[#93c5fd]">{statusMsg}</div>}
            </div>
          )}

          <div className="mt-3 flex items-center gap-1.5">
            {hasUpdate ? (
              <button
                type="button"
                disabled={installing}
                onClick={() => void handleInstall()}
                className="flex-1 rounded bg-[#2563eb] py-1.5 text-[10.5px] font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60"
              >
                {installing ? 'Updating…' : desktop ? 'Update Now' : 'Download Update'}
              </button>
            ) : (
              <button
                type="button"
                disabled={checking}
                onClick={() => void runCheck()}
                className="flex-1 rounded border border-[#334155] bg-[#1a2232] py-1 text-[10.5px] font-medium text-[#e2e8f0] hover:bg-[#243047] disabled:opacity-60"
              >
                {checking ? 'Checking…' : 'Check Again'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const url = info?.htmlUrl || 'https://github.com/Niss54/Cad-Lab/releases'
                if (desktop && window.cadDesktop?.openReleasePage) void window.cadDesktop.openReleasePage(url)
                else window.open(url, '_blank', 'noopener,noreferrer')
              }}
              className="rounded border border-[#2d374c] px-2 py-1 text-[10px] text-[#94a3b8] hover:text-white"
              title="View GitHub Releases"
            >
              Notes
            </button>
            {!desktop && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded border border-[#2d374c] px-2 py-1 text-[10px] text-[#93c5fd] hover:text-white"
                title="Reload latest web build"
              >
                Reload
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
