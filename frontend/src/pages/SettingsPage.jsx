import React, { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import { useAuth } from '../context/useAuth'
import { usePlayer } from '../context/usePlayer'
import {
  checkSubscriptionNow,
  createApiKey,
  createSubscription,
  createWebhook,
  deleteSubscription,
  deleteWebhook,
  getIntegrationsSettings,
  getWebhookDeliveries,
  listApiKeys,
  listSessions,
  listSubscriptions,
  listWebhooks,
  revokeApiKey,
  revokeSession,
  testIntegration,
  testWebhook,
  updateIntegrationsSettings,
} from '../api/client'

const SETTINGS_TABS = [
  { id: 'api', label: 'API Keys', icon: 'key' },
  { id: 'webhooks', label: 'Webhooks', icon: 'webhook' },
  { id: 'rss', label: 'Podcast RSS', icon: 'rss_feed' },
  { id: 'integrations', label: 'Integrations', icon: 'hub' },
  { id: 'sessions', label: 'Sessions & Security', icon: 'security' },
]

export default function SettingsPage({ initialTab = 'api' }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const { isAuthenticated, logoutEverywhere } = useAuth()
  const { showToast } = usePlayer()

  const urlTab = searchParams.get('tab')
  const [activeTab, setActiveTab] = useState(
    SETTINGS_TABS.some((t) => t.id === urlTab) ? urlTab : initialTab
  )

  // API Keys state
  const [apiKeys, setApiKeys] = useState([])
  const [keyName, setKeyName] = useState('')
  const [keyScopes, setKeyScopes] = useState(['read', 'write'])
  const [keyRateLimit, setKeyRateLimit] = useState('60')
  const [createdRawKey, setCreatedRawKey] = useState('')

  // Webhooks state
  const [webhooks, setWebhooks] = useState([])
  const [hookUrl, setHookUrl] = useState('')
  const [hookEvents, setHookEvents] = useState(['job.completed', 'job.failed'])
  const [createdHookSecret, setCreatedHookSecret] = useState('')
  const [deliveriesByHook, setDeliveriesByHook] = useState({})
  const [openDeliveriesId, setOpenDeliveriesId] = useState(null)

  // RSS state
  const [subscriptions, setSubscriptions] = useState([])
  const [watchDirEnabled, setWatchDirEnabled] = useState(false)
  const [feedUrl, setFeedUrl] = useState('')
  const [feedTitle, setFeedTitle] = useState('')
  const [feedLens, setFeedLens] = useState('podcast')
  const [checkingSubId, setCheckingSubId] = useState(null)

  // Integrations state
  const [integConfig, setIntegConfig] = useState(null)
  const [emailEnabled, setEmailEnabled] = useState(false)
  const [emailTo, setEmailTo] = useState('')
  const [slackEnabled, setSlackEnabled] = useState(false)
  const [slackWebhookInput, setSlackWebhookInput] = useState('')
  const [notionEnabled, setNotionEnabled] = useState(false)
  const [notionParentId, setNotionParentId] = useState('')
  const [notionTokenInput, setNotionTokenInput] = useState('')
  const [savingInteg, setSavingInteg] = useState(false)
  const [testingProvider, setTestingProvider] = useState(null)

  // Sessions state
  const [sessions, setSessions] = useState([])
  const [revokingAll, setRevokingAll] = useState(false)

  const loadAll = useCallback(async () => {
    if (!isAuthenticated) return
    try {
      const [kRes, wRes, sRes, iRes, sessRes] = await Promise.all([
        listApiKeys(),
        listWebhooks(),
        listSubscriptions(),
        getIntegrationsSettings(),
        listSessions().catch(() => ({ sessions: [] })),
      ])
      setApiKeys(kRes.api_keys || [])
      setWebhooks(wRes.webhooks || [])
      setSubscriptions(sRes.subscriptions || [])
      setWatchDirEnabled(Boolean(sRes.watch_dir_enabled))
      setIntegConfig(iRes)
      setEmailEnabled(Boolean(iRes.email_enabled))
      setEmailTo(iRes.email_to || '')
      setSlackEnabled(Boolean(iRes.slack_enabled))
      setNotionEnabled(Boolean(iRes.notion_enabled))
      setNotionParentId(iRes.notion_parent_page_id || '')
      setSessions(sessRes.sessions || [])
    } catch (err) {
      showToast('Failed to load settings: ' + (err.response?.data?.detail || err.message))
    }
  }, [isAuthenticated, showToast])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const switchTab = (tabId) => {
    setActiveTab(tabId)
    setSearchParams({ tab: tabId }, { replace: true })
  }

  const handleCreateApiKey = async (e) => {
    e.preventDefault()
    if (!keyName.trim()) {
      showToast('Enter a name for the API key')
      return
    }
    try {
      const res = await createApiKey({
        name: keyName.trim(),
        scopes: keyScopes.length ? keyScopes : ['read'],
        rateLimitPerMin: Number(keyRateLimit) || 60,
      })
      setCreatedRawKey(res.raw_key)
      setKeyName('')
      setApiKeys((prev) => [res.api_key, ...prev])
      showToast('API key created — copy it now')
    } catch (err) {
      showToast(err.response?.data?.detail || 'Failed to create API key')
    }
  }

  const handleRevokeKey = async (keyId) => {
    try {
      await revokeApiKey(keyId)
      setApiKeys((prev) =>
        prev.map((k) => (k.key_id === keyId ? { ...k, revoked: true } : k))
      )
      showToast('API key revoked')
    } catch (err) {
      showToast(err.response?.data?.detail || 'Could not revoke API key')
    }
  }

  const handleCreateWebhook = async (e) => {
    e.preventDefault()
    if (!hookUrl.trim()) return
    try {
      const res = await createWebhook({
        url: hookUrl.trim(),
        events: hookEvents.length ? hookEvents : ['job.completed'],
      })
      setCreatedHookSecret(res.signing_secret)
      setHookUrl('')
      setWebhooks((prev) => [res.webhook, ...prev])
      showToast('Webhook registered — save the signing secret')
    } catch (err) {
      showToast(err.response?.data?.detail || 'Failed to register webhook')
    }
  }

  const handleDeleteWebhook = async (webhookId) => {
    try {
      await deleteWebhook(webhookId)
      setWebhooks((prev) => prev.filter((w) => w.webhook_id !== webhookId))
      showToast('Webhook removed')
    } catch (err) {
      showToast(err.response?.data?.detail || 'Failed to delete webhook')
    }
  }

  const handleToggleDeliveries = async (webhookId) => {
    if (openDeliveriesId === webhookId) {
      setOpenDeliveriesId(null)
      return
    }
    setOpenDeliveriesId(webhookId)
    try {
      const res = await getWebhookDeliveries(webhookId)
      setDeliveriesByHook((prev) => ({ ...prev, [webhookId]: res.deliveries || [] }))
    } catch {
      showToast('Failed to load webhook deliveries')
    }
  }

  const handleTestWebhook = async (webhookId) => {
    try {
      const res = await testWebhook(webhookId)
      setOpenDeliveriesId(webhookId)
      const listRes = await getWebhookDeliveries(webhookId)
      setDeliveriesByHook((prev) => ({ ...prev, [webhookId]: listRes.deliveries || [] }))
      showToast(
        res.status === 'delivered'
          ? `Test webhook delivered (HTTP ${res.http_status})`
          : `Test delivery failed: ${res.error || 'error'}`
      )
    } catch (err) {
      showToast(err.response?.data?.detail || 'Webhook test failed')
    }
  }

  const handleAddSubscription = async (e) => {
    e.preventDefault()
    if (!feedUrl.trim()) return
    try {
      const item = await createSubscription({
        feedUrl: feedUrl.trim(),
        title: feedTitle.trim() || null,
        outputLens: feedLens,
        autoGenerateLens: true,
      })
      setSubscriptions((prev) => [item, ...prev])
      setFeedUrl('')
      setFeedTitle('')
      showToast('Podcast RSS subscription added')
    } catch (err) {
      showToast(err.response?.data?.detail || 'Failed to subscribe to RSS feed')
    }
  }

  const handleCheckSubscription = async (subId) => {
    setCheckingSubId(subId)
    try {
      const res = await checkSubscriptionNow(subId)
      await loadAll()
      if (res.error) {
        showToast('RSS check error: ' + res.error)
      } else {
        showToast(`Checked feed: ${(res.ingested || []).length} new episode(s) queued`)
      }
    } catch (err) {
      showToast(err.response?.data?.detail || 'Failed to poll feed')
    } finally {
      setCheckingSubId(null)
    }
  }

  const handleDeleteSubscription = async (subId) => {
    try {
      await deleteSubscription(subId)
      setSubscriptions((prev) => prev.filter((s) => s.sub_id !== subId))
      showToast('Subscription removed')
    } catch (err) {
      showToast(err.response?.data?.detail || 'Failed to remove subscription')
    }
  }

  const handleSaveIntegrations = async (e) => {
    e.preventDefault()
    setSavingInteg(true)
    try {
      const payload = {
        email_enabled: emailEnabled,
        email_to: emailTo.trim(),
        slack_enabled: slackEnabled,
        notion_enabled: notionEnabled,
        notion_parent_page_id: notionParentId.trim(),
      }
      if (slackWebhookInput.trim()) payload.slack_webhook_url = slackWebhookInput.trim()
      if (notionTokenInput.trim()) payload.notion_token = notionTokenInput.trim()

      const updated = await updateIntegrationsSettings(payload)
      setIntegConfig(updated)
      setSlackWebhookInput('')
      setNotionTokenInput('')
      showToast('Integration preferences saved')
    } catch (err) {
      showToast(err.response?.data?.detail || 'Could not save integration settings')
    } finally {
      setSavingInteg(false)
    }
  }

  const handleTestProvider = async (provider) => {
    setTestingProvider(provider)
    try {
      const res = await testIntegration(provider)
      showToast(res.detail || `${provider} test succeeded`)
    } catch (err) {
      showToast(err.response?.data?.detail || `${provider} test failed`)
    } finally {
      setTestingProvider(null)
    }
  }

  return (
    <AppLayout subtitle="Settings">
      <div className="px-4 sm:px-6 pb-20 flex flex-col gap-6 max-w-5xl mx-auto w-full">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2 text-primary font-mono text-xs uppercase tracking-widest font-bold">
              <span className="material-symbols-outlined text-[16px]">tune</span>
              Automation & Developer Settings
            </div>
            <h1 className="font-headline-lg text-2xl sm:text-3xl font-extrabold text-on-surface">
              API Keys, Webhooks & Integrations
            </h1>
            <p className="text-sm text-on-surface-variant">
              Manage scoped API access, signed job webhooks, podcast RSS polling, and Slack / Email / Notion digests.
            </p>
          </div>
          <Link
            to="/"
            className="self-start sm:self-auto px-4 py-2 rounded-full bg-surface-container-high border border-outline-variant/30 text-xs font-bold text-on-surface hover:bg-surface-container-highest flex items-center gap-1.5 no-underline"
          >
            <span className="material-symbols-outlined text-[16px]">arrow_back</span>
            Back to Home
          </Link>
        </div>

        {!isAuthenticated ? (
          <div className="p-8 rounded-2xl bg-surface-container border border-outline-variant/30 text-center flex flex-col items-center gap-3">
            <span className="material-symbols-outlined text-4xl text-primary">lock</span>
            <h2 className="font-headline-sm font-bold text-on-surface">Sign in to configure automation</h2>
            <p className="text-sm text-on-surface-variant max-w-md">
              API keys, webhooks, RSS subscriptions, and integration secrets are isolated per account.
            </p>
            <Link
              to="/login"
              className="px-5 py-2.5 rounded-full bg-primary text-on-primary text-xs font-bold no-underline"
            >
              Sign In
            </Link>
          </div>
        ) : (
          <>
            {/* Segmented Tab Bar */}
            <div className="flex flex-wrap gap-2 p-1.5 rounded-2xl bg-surface-container border border-outline-variant/25">
              {SETTINGS_TABS.map((tab) => {
                const active = activeTab === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => switchTab(tab.id)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                      active
                        ? 'bg-primary text-on-primary shadow'
                        : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[16px]">{tab.icon}</span>
                    <span>{tab.label}</span>
                  </button>
                )
              })}
            </div>

            {/* 1. API KEYS */}
            {activeTab === 'api' && (
              <div className="flex flex-col gap-5">
                {createdRawKey && (
                  <div className="p-4 rounded-2xl bg-secondary/15 border border-secondary/40 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-secondary flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[16px]">verified_user</span>
                        Copy your API key now — it will never be displayed again
                      </span>
                      <button
                        type="button"
                        onClick={() => setCreatedRawKey('')}
                        className="text-xs text-on-surface-variant hover:text-on-surface"
                      >
                        Dismiss
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 p-2.5 rounded-xl bg-surface-container-lowest font-mono text-xs text-on-surface break-all border border-outline-variant/30">
                        {createdRawKey}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(createdRawKey)
                          showToast('API key copied to clipboard')
                        }}
                        className="px-3.5 py-2.5 rounded-xl bg-secondary text-on-secondary text-xs font-bold shrink-0"
                      >
                        Copy
                      </button>
                    </div>
                  </div>
                )}

                <form
                  onSubmit={handleCreateApiKey}
                  className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-4"
                >
                  <span className="font-headline-sm text-base font-bold text-on-surface">
                    Create Scoped API Key (`X-API-Key`)
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="flex flex-col gap-1 sm:col-span-2">
                      <label className="text-[11px] font-semibold text-on-surface-variant">Key Label</label>
                      <input
                        type="text"
                        required
                        placeholder="CLI Automation or CI Pipeline"
                        value={keyName}
                        onChange={(e) => setKeyName(e.target.value)}
                        className="h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/30 text-xs text-on-surface"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-semibold text-on-surface-variant">Rate Limit / Min</label>
                      <input
                        type="number"
                        min={1}
                        max={600}
                        value={keyRateLimit}
                        onChange={(e) => setKeyRateLimit(e.target.value)}
                        className="h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/30 text-xs font-mono text-on-surface"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-4 text-xs text-on-surface">
                      {['read', 'write'].map((sc) => (
                        <label key={sc} className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={keyScopes.includes(sc)}
                            onChange={(e) =>
                              setKeyScopes((prev) =>
                                e.target.checked ? [...new Set([...prev, sc])] : prev.filter((x) => x !== sc)
                              )
                            }
                            className="accent-primary"
                          />
                          <span className="uppercase font-mono text-[11px] font-bold">{sc}</span>
                        </label>
                      ))}
                    </div>
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-primary text-on-primary text-xs font-bold flex items-center gap-1.5"
                    >
                      <span className="material-symbols-outlined text-[16px]">add</span>
                      Generate Key
                    </button>
                  </div>
                </form>

                <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
                  <span className="font-headline-sm text-base font-bold text-on-surface">
                    Active & Revoked Keys ({apiKeys.length})
                  </span>
                  {apiKeys.length === 0 ? (
                    <span className="text-xs text-on-surface-variant">No API keys created yet.</span>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {apiKeys.map((k) => (
                        <div
                          key={k.key_id}
                          className="p-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant/25 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="flex flex-col gap-0.5">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-on-surface">{k.name}</span>
                              <code className="px-2 py-0.5 rounded bg-surface-container-high font-mono text-[10px] text-primary">
                                {k.key_prefix}...
                              </code>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  k.revoked ? 'bg-red-500/15 text-red-400' : 'bg-secondary/15 text-secondary'
                                }`}
                              >
                                {k.revoked ? 'Revoked' : 'Active'}
                              </span>
                            </div>
                            <span className="text-[11px] text-on-surface-variant font-mono">
                              Scopes: {(k.scopes || []).join(', ')} • Limit: {k.rate_limit_per_min}/min
                            </span>
                          </div>
                          {!k.revoked && (
                            <button
                              type="button"
                              onClick={() => handleRevokeKey(k.key_id)}
                              className="px-3 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-bold"
                            >
                              Revoke
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 2. WEBHOOKS */}
            {activeTab === 'webhooks' && (
              <div className="flex flex-col gap-5">
                {createdHookSecret && (
                  <div className="p-4 rounded-2xl bg-secondary/15 border border-secondary/40 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-secondary">
                        Webhook HMAC-SHA256 Signing Secret (shown once)
                      </span>
                      <button
                        type="button"
                        onClick={() => setCreatedHookSecret('')}
                        className="text-xs text-on-surface-variant"
                      >
                        Dismiss
                      </button>
                    </div>
                    <code className="p-2 rounded-lg bg-surface-container-lowest font-mono text-xs text-on-surface break-all">
                      {createdHookSecret}
                    </code>
                  </div>
                )}

                <form
                  onSubmit={handleCreateWebhook}
                  className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-4"
                >
                  <span className="font-headline-sm text-base font-bold text-on-surface">
                    Register Webhook Endpoint
                  </span>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <input
                      type="url"
                      required
                      placeholder="https://example.com/webhooks/echotag"
                      value={hookUrl}
                      onChange={(e) => setHookUrl(e.target.value)}
                      className="flex-1 h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/30 text-xs text-on-surface"
                    />
                    <button
                      type="submit"
                      className="px-4 h-10 rounded-xl bg-primary text-on-primary text-xs font-bold whitespace-nowrap"
                    >
                      Add Webhook
                    </button>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-on-surface">
                    {['job.completed', 'job.failed'].map((ev) => (
                      <label key={ev} className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={hookEvents.includes(ev)}
                          onChange={(e) =>
                            setHookEvents((prev) =>
                              e.target.checked ? [...new Set([...prev, ev])] : prev.filter((x) => x !== ev)
                            )
                          }
                          className="accent-primary"
                        />
                        <code className="font-mono text-[11px]">{ev}</code>
                      </label>
                    ))}
                  </div>
                </form>

                <div className="flex flex-col gap-3">
                  {webhooks.map((w) => (
                    <div
                      key={w.webhook_id}
                      className="p-4 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-col">
                          <span className="text-xs font-bold text-on-surface break-all">{w.url}</span>
                          <span className="text-[11px] text-on-surface-variant font-mono">
                            Events: {(w.events || []).join(', ')} • Secret: {w.secret_preview || 'configured'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleTestWebhook(w.webhook_id)}
                            className="px-3 py-1.5 rounded-lg bg-secondary/15 hover:bg-secondary/25 text-secondary text-xs font-bold"
                          >
                            Send test event
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleDeliveries(w.webhook_id)}
                            className="px-3 py-1.5 rounded-lg bg-surface-container-high text-on-surface text-xs font-semibold"
                          >
                            Delivery Log
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteWebhook(w.webhook_id)}
                            className="px-3 py-1.5 rounded-lg bg-red-500/10 text-red-400 text-xs font-bold"
                          >
                            Delete
                          </button>
                        </div>
                      </div>

                      {openDeliveriesId === w.webhook_id && (
                        <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/20 flex flex-col gap-1.5">
                          <span className="text-[11px] font-bold text-on-surface-variant">Recent Deliveries</span>
                          {(deliveriesByHook[w.webhook_id] || []).length === 0 ? (
                            <span className="text-xs text-on-surface-variant">No deliveries recorded yet.</span>
                          ) : (
                            (deliveriesByHook[w.webhook_id] || []).map((d) => (
                              <div key={d.delivery_id} className="flex items-center justify-between text-[11px] font-mono">
                                <span className={d.status === 'delivered' ? 'text-secondary' : 'text-red-400'}>
                                  [{d.status}] {d.event} • attempt {d.attempt}
                                </span>
                                <span className="text-on-surface-variant">
                                  {d.http_status ? `HTTP ${d.http_status}` : d.error || 'pending'}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 3. PODCAST RSS */}
            {activeTab === 'rss' && (
              <div className="flex flex-col gap-5">
                <div className="p-3.5 rounded-xl bg-surface-container border border-outline-variant/30 flex items-center justify-between gap-2 text-xs">
                  <span className="text-on-surface-variant">
                    Automatic folder ingestion (`WATCH_DIR`):{' '}
                    <strong className={watchDirEnabled ? 'text-secondary' : 'text-on-surface'}>
                      {watchDirEnabled ? 'Enabled' : 'Disabled (default)'}
                    </strong>
                  </span>
                </div>

                <form
                  onSubmit={handleAddSubscription}
                  className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3"
                >
                  <span className="font-headline-sm text-base font-bold text-on-surface">
                    Subscribe to Podcast RSS Feed
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="url"
                      required
                      placeholder="https://example.com/podcast/feed.xml"
                      value={feedUrl}
                      onChange={(e) => setFeedUrl(e.target.value)}
                      className="sm:col-span-2 h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/30 text-xs text-on-surface"
                    />
                    <select
                      value={feedLens}
                      onChange={(e) => setFeedLens(e.target.value)}
                      className="h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/30 text-xs text-on-surface"
                    >
                      <option value="podcast">Lens: Podcast</option>
                      <option value="overview">Lens: Overview</option>
                      <option value="study">Lens: Study</option>
                      <option value="meeting">Lens: Meeting</option>
                    </select>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <input
                      type="text"
                      placeholder="Optional custom feed name"
                      value={feedTitle}
                      onChange={(e) => setFeedTitle(e.target.value)}
                      className="flex-1 h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/30 text-xs text-on-surface"
                    />
                    <button
                      type="submit"
                      className="px-4 h-10 rounded-xl bg-primary text-on-primary text-xs font-bold"
                    >
                      Subscribe Feed
                    </button>
                  </div>
                </form>

                <div className="flex flex-col gap-3">
                  {subscriptions.map((sub) => (
                    <div
                      key={sub.sub_id}
                      className="p-4 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <span className="text-xs font-bold text-on-surface truncate">{sub.title}</span>
                        <span className="text-[11px] text-on-surface-variant font-mono truncate">{sub.feed_url}</span>
                        <span className="text-[11px] text-on-surface-variant">
                          Lens: {sub.output_lens} • Ingested episodes: {sub.ingested_count}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={checkingSubId === sub.sub_id}
                          onClick={() => handleCheckSubscription(sub.sub_id)}
                          className="px-3 py-1.5 rounded-lg bg-secondary/15 hover:bg-secondary/25 text-secondary text-xs font-bold disabled:opacity-50"
                        >
                          {checkingSubId === sub.sub_id ? 'Checking...' : 'Check now'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSubscription(sub.sub_id)}
                          className="px-3 py-1.5 rounded-lg bg-red-500/10 text-red-400 text-xs font-bold"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 4. INTEGRATIONS */}
            {activeTab === 'integrations' && (
              <form
                onSubmit={handleSaveIntegrations}
                className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-5"
              >
                {/* Email */}
                <div className="p-4 rounded-xl bg-surface-container-lowest border border-outline-variant/25 flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-primary text-[20px]">mail</span>
                      <span className="font-bold text-sm text-on-surface">Email Digest (SMTP)</span>
                    </div>
                    <button
                      type="button"
                      disabled={testingProvider === 'email'}
                      onClick={() => handleTestProvider('email')}
                      className="px-3 py-1 rounded-lg bg-surface-container-high text-xs font-bold text-secondary"
                    >
                      Send test
                    </button>
                  </div>
                  <span className="text-[11px] text-on-surface-variant">
                    Server SMTP status: {integConfig?.smtp_configured ? 'Configured via backend/.env' : 'Not configured in backend/.env'}
                  </span>
                  <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
                    <label className="inline-flex items-center gap-2 text-xs text-on-surface">
                      <input
                        type="checkbox"
                        checked={emailEnabled}
                        onChange={(e) => setEmailEnabled(e.target.checked)}
                        className="accent-primary"
                      />
                      Auto-email digest on completion
                    </label>
                    <input
                      type="email"
                      placeholder="recipient@example.com"
                      value={emailTo}
                      onChange={(e) => setEmailTo(e.target.value)}
                      className="flex-1 h-9 px-3 rounded-lg bg-surface-container border border-outline-variant/30 text-xs text-on-surface"
                    />
                  </div>
                </div>

                {/* Slack */}
                <div className="p-4 rounded-xl bg-surface-container-lowest border border-outline-variant/25 flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-secondary text-[20px]">forum</span>
                      <span className="font-bold text-sm text-on-surface">Slack Incoming Webhook</span>
                    </div>
                    <button
                      type="button"
                      disabled={testingProvider === 'slack'}
                      onClick={() => handleTestProvider('slack')}
                      className="px-3 py-1 rounded-lg bg-surface-container-high text-xs font-bold text-secondary"
                    >
                      Send test
                    </button>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs text-on-surface">
                    <input
                      type="checkbox"
                      checked={slackEnabled}
                      onChange={(e) => setSlackEnabled(e.target.checked)}
                      className="accent-primary"
                    />
                    Post summary card to Slack on job completion
                  </label>
                  <input
                    type="password"
                    placeholder={
                      integConfig?.has_slack_webhook
                        ? `Saved (${integConfig.slack_webhook_masked}) — enter new URL to replace`
                        : 'https://hooks.slack.com/services/...'
                    }
                    value={slackWebhookInput}
                    onChange={(e) => setSlackWebhookInput(e.target.value)}
                    className="h-9 px-3 rounded-lg bg-surface-container border border-outline-variant/30 text-xs text-on-surface"
                  />
                </div>

                {/* Notion */}
                <div className="p-4 rounded-xl bg-surface-container-lowest border border-outline-variant/25 flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-primary text-[20px]">article</span>
                      <span className="font-bold text-sm text-on-surface">Notion Page Export</span>
                    </div>
                    <button
                      type="button"
                      disabled={testingProvider === 'notion'}
                      onClick={() => handleTestProvider('notion')}
                      className="px-3 py-1 rounded-lg bg-surface-container-high text-xs font-bold text-secondary"
                    >
                      Send test
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      placeholder="Notion Parent Page ID"
                      value={notionParentId}
                      onChange={(e) => setNotionParentId(e.target.value)}
                      className="h-9 px-3 rounded-lg bg-surface-container border border-outline-variant/30 text-xs text-on-surface"
                    />
                    <input
                      type="password"
                      placeholder={
                        integConfig?.has_notion_token
                          ? `Saved (${integConfig.notion_token_masked}) — enter new token to replace`
                          : 'secret_notion_integration_token'
                      }
                      value={notionTokenInput}
                      onChange={(e) => setNotionTokenInput(e.target.value)}
                      className="h-9 px-3 rounded-lg bg-surface-container border border-outline-variant/30 text-xs text-on-surface"
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingInteg}
                    className="px-5 py-2.5 rounded-xl bg-primary text-on-primary text-xs font-bold disabled:opacity-50"
                  >
                    {savingInteg ? 'Saving...' : 'Save Integration Settings'}
                  </button>
                </div>
              </form>
            )}

            {/* 5. ACTIVE SESSIONS & SECURITY */}
            {activeTab === 'sessions' && (
              <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/25 flex flex-col gap-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="font-headline-sm font-bold text-on-surface">Active Sessions</h2>
                    <p className="text-xs text-on-surface-variant">
                      Rotating refresh sessions stored hashed in MongoDB. Access tokens stay in memory only.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={revokingAll}
                    onClick={async () => {
                      setRevokingAll(true)
                      try {
                        await logoutEverywhere()
                        showToast('Signed out from all active sessions')
                      } catch (err) {
                        showToast(err.response?.data?.detail || 'Failed to revoke sessions')
                      } finally {
                        setRevokingAll(false)
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-error/15 border border-error/40 text-xs font-bold text-error hover:bg-error/25 disabled:opacity-50 shrink-0"
                  >
                    {revokingAll ? 'Signing out...' : 'Sign out everywhere'}
                  </button>
                </div>

                {sessions.length === 0 ? (
                  <p className="text-xs text-on-surface-variant py-4 text-center">No active refresh sessions reported.</p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {sessions.map((s) => (
                      <div
                        key={s.session_id}
                        className="p-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <span className="text-xs font-bold text-on-surface truncate">
                            {s.user_agent || 'Browser session'}
                          </span>
                          <span className="text-[11px] font-mono text-on-surface-variant">
                            IP: {s.ip_address || 'unknown'} · Last active: {s.last_used_at ? new Date(s.last_used_at).toLocaleString() : 'now'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await revokeSession(s.session_id)
                              setSessions((prev) => prev.filter((item) => item.session_id !== s.session_id))
                              showToast('Session revoked')
                            } catch (err) {
                              showToast(err.response?.data?.detail || 'Could not revoke session')
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-surface-container-high text-xs font-bold text-error hover:bg-error/15 self-start sm:self-auto"
                        >
                          Revoke
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </AppLayout>
  )
}
