import { readLocal, savePreference } from './utils/browserStorage'
import { Component, useState, useEffect, useCallback, Suspense, type ReactNode } from 'react'
import { lazyModule as lazy } from './utils/lazyModule'
import { BrowserRouter, Routes, Route, useLocation, Navigate, matchPath } from 'react-router-dom'
import { Layout } from './components/Layout'
import english from './constants/locales/en'
import { LoadingPlaceholder } from './components/LoadingPlaceholder'
import { RouteLoadingSkeleton } from './components/RouteLoadingSkeleton'
import { type LangKey, type LangData, loadLangData, getSystemLang, getHtmlLang, getPreferredLang } from './constants/lang'
import { FIGURE_PRINT_TERMS } from './constants/figurePrintTerms'
import { PET_PHOTO_ENABLED } from './constants/petPhoto'
import { petRouteKey, resolveSpeciesFromLocation, speciesPath } from './utils/petRoute'

// Lazy load pages
const CollectionPage = lazy(() => import('./pages/CollectionPage').then(m => ({ default: m.CollectionPage })))
const GeneratePage = lazy(() => import('./pages/GeneratePage').then(m => ({ default: m.GeneratePage })))
const EditPage = lazy(() => import('./pages/EditPage').then(m => ({ default: m.EditPage })))
const OrdersPage = lazy(() => import('./pages/OrdersPage').then(m => ({ default: m.OrdersPage })))
const ProfilePage = lazy(() => import('./pages/ProfilePage').then(m => ({ default: m.ProfilePage })))
const ProPage = lazy(() => import('./pages/ProPage').then(m => ({ default: m.ProPage })))
const PublicPage = lazy(() => import('./pages/PublicPage').then(m => ({ default: m.PublicPage })))
const PrivacyPolicyPage = lazy(() => import('./pages/PrivacyPolicyPage').then(m => ({ default: m.PrivacyPolicyPage })))
const TermsOfServicePage = lazy(() => import('./pages/TermsOfServicePage').then(m => ({ default: m.TermsOfServicePage })))
const ShippingRefundPolicyPage = lazy(() => import('./pages/ShippingRefundPolicyPage').then(m => ({ default: m.ShippingRefundPolicyPage })))
const ArticlePage = lazy(() => import('./pages/ArticlePage').then(m => ({ default: m.ArticlePage })))
const MonitorPage = lazy(() => import('./pages/MonitorPage').then(m => ({ default: m.MonitorPage })))
const FinancialsPage = lazy(() => import('./pages/FinancialsPage').then(m => ({ default: m.FinancialsPage })))
const FixedAssetsPage = lazy(() => import('./pages/FixedAssetsPage').then(m => ({ default: m.FixedAssetsPage })))
const LedgerPage = lazy(() => import('./pages/LedgerPage').then(m => ({ default: m.LedgerPage })))
const DiscoveryPage = lazy(() => import('./pages/DiscoveryPage').then(m => ({ default: m.DiscoveryPage })))
const FigurePrintPage = lazy(() => import('./pages/FigurePrintPage').then(m => ({ default: m.FigurePrintPage })))
const FigureOrigamiPage = lazy(() => import('./pages/FigureOrigamiPage').then(m => ({ default: m.FigureOrigamiPage })))
const PetFigurePage = lazy(() => import('./pages/PetFigurePage'))
const FigurePrintTermsPage = lazy(() => import('./pages/FigurePrintTermsPage').then(m => ({ default: m.FigurePrintTermsPage })))
const FigureManagePage = lazy(() => import('./pages/FigureManagePage').then(m => ({ default: m.FigureManagePage })))
const FigurePage = lazy(() => import('./pages/FigurePage').then(m => ({ default: m.FigurePage })))
const CreditsPage = lazy(() => import('./pages/CreditsPage').then(m => ({ default: m.CreditsPage })))
const SpaceAuthorizePage = lazy(() => import('./pages/SpaceAuthorizePage').then(m => ({ default: m.SpaceAuthorizePage })))
const SpaceLoginPage = lazy(() => import('./pages/SpaceLoginPage').then(m => ({ default: m.SpaceLoginPage })))
const SpacePage = lazy(() => import('./pages/SpacePage').then(m => ({ default: m.SpacePage })))
const PetPage = lazy(() => import('./pages/PetPage').then(m => ({ default: m.PetPage })))
const PetLibraryPage = lazy(() => import('./pages/PetLibraryPage'))
const PendingPetDetail = lazy(() => import('./pages/petLibrary/PendingDetail'))
const PetAppsPage = lazy(() => import('./pages/PetAppsPage'))
const PetGeneratePage = PET_PHOTO_ENABLED ? lazy(() => import('./pages/PetGeneratePage')) : null
const TerrainLabPage = import.meta.env.DEV
  ? lazy(() => import('./pages/TerrainLabPage').then(m => ({ default: m.TerrainLabPage })))
  : () => null
const HomePage = lazy(() => import('./pages/HomePage').then(m => ({ default: m.HomePage })))


class RouteErrorBoundary extends Component<{ current: LangData, children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    const { current, children } = this.props
    if (!this.state.failed) return children
    return <div role="alert" className="m-auto p-6 text-center text-white">
      <p>{current.common.requestFailed}</p>
      <button type="button" className="mt-3 underline cursor-pointer" onClick={() => window.location.reload()}>
        {current.figurePrint.retry}
      </button>
    </div>
  }
}

const getStoredIsAuto = () => readLocal('isAuto') !== 'false'

function isPetDetailLink({ pathname, search }: Pick<Location, 'pathname' | 'search'>) {
  return matchPath('/pet/:userId', pathname) !== null && !!new URLSearchParams(search).get('view')
}

function usesInlineLoading(location: Pick<Location, 'pathname' | 'search'>) {
  return location.pathname === '/' || matchPath('/skin/', location.pathname) !== null || isPetDetailLink(location)
}

function FigureRedirect() {
  const location = useLocation()
  const params = new URLSearchParams(location.search)
  const basePath = params.has('postId') ? '/figure/discussions' : '/figure/3dprint'
  const target = `${basePath}${location.search}${location.hash}`
  return <Navigate to={target} replace />
}

function PetRedirect() {
  const location = useLocation()
  const basePath = /^\/pet\/edit\/*$/i.test(location.pathname) || new URLSearchParams(location.search).has('species')
    ? speciesPath(resolveSpeciesFromLocation(location.pathname, location.search)) : '/pet/discover'
  return <Navigate to={`${basePath}${location.search}${location.hash}`} replace />
}

function LegacyOpenRedirect() {
  const location = useLocation()
  const target = `${location.pathname.replace(/^\/skin\/open/, '/public')}${location.search}${location.hash}`
  return <Navigate to={target} replace />
}

function SpaceIntroRedirect() {
  const location = useLocation()
  return <Navigate to={`/space/intro${location.search}${location.hash}`} replace />
}

function SpaceAppRedirect() {
  const location = useLocation()
  const target = new URL(import.meta.env.VITE_SPACE_URL || (import.meta.env.DEV ? '/space/app/' : 'https://space.entropydrop.com/'), window.location.href)
  target.search = location.search
  target.hash = location.hash
  return <Navigate to={`/space/login?destination=${encodeURIComponent(target.href)}`} replace />
}

function RouteReadySignal({ children, onReady }: { children: ReactNode, onReady: () => void }) {
  useEffect(() => {
    const frame = window.requestAnimationFrame(onReady)
    return () => window.cancelAnimationFrame(frame)
  }, [onReady])

  return children
}

function RouteTransition({ children, current, showLoadingSkeleton = true }: {
  children: ReactNode,
  current: LangData,
  showLoadingSkeleton?: boolean
}) {
  const location = useLocation()
  const [isRouteReady, setIsRouteReady] = useState(false)
  const [showSkeleton, setShowSkeleton] = useState(false)
  const markRouteReady = useCallback(() => setIsRouteReady(true), [])

  useEffect(() => {
    if (!showLoadingSkeleton) return
    const timeout = window.setTimeout(() => setShowSkeleton(true), 150)
    return () => window.clearTimeout(timeout)
  }, [showLoadingSkeleton])

  return (
    <RouteErrorBoundary current={current}>
      <Suspense fallback={isPetDetailLink(location)
        ? <Suspense fallback={null}><PendingPetDetail current={current} /></Suspense>
        : null}>
        <RouteReadySignal onReady={markRouteReady}>
          {children}
        </RouteReadySignal>
      </Suspense>
      {showLoadingSkeleton && !isRouteReady && showSkeleton && <RouteLoadingSkeleton current={current} />}
    </RouteErrorBoundary>
  )
}

function AppContent({ currentLangData: preferredLangData, lang, setLang, isAuto, setIsAuto }: {
  currentLangData: LangData,
  lang: LangKey,
  setLang: (l: LangKey) => void,
  isAuto: boolean,
  setIsAuto: (a: boolean) => void
}) {
  const location = useLocation()
  const normalizedPath = location.pathname.replace(/\/+$/, '') || '/'
  const isPolicyPage = ['/skin/privacy', '/skin/tos', '/skin/refund-policy', FIGURE_PRINT_TERMS.legacyPath].includes(normalizedPath)
  const isSpaceLandingPage = ['/space', '/space/intro', '/space/login'].includes(normalizedPath)
  const currentLangData = isSpaceLandingPage ? english : preferredLangData

  // Keep <html lang> in sync across all routes, including standalone policy pages that bypass Layout.
  useEffect(() => {
    document.documentElement.lang = getHtmlLang(currentLangData.lang)
  }, [currentLangData.lang])

  const routes = (
    <RouteTransition key={petRouteKey(location.pathname)} current={currentLangData} showLoadingSkeleton={!usesInlineLoading(location)}>
      <Routes>
        <Route path="/" element={<HomePage current={currentLangData} />} />
        <Route path="/home" element={<Navigate to="/" replace />} />
        <Route path="/skin/" element={<DiscoveryPage current={currentLangData} />} />
        <Route path="/skin/generate" element={<GeneratePage current={currentLangData} />} />
        <Route path="/credits" element={<CreditsPage current={currentLangData} />} />
        <Route path="/skin/edit" element={<EditPage current={currentLangData} />} />
        <Route path="/skin/print" element={<Navigate to="/figure/3dprint" replace />} />
        <Route path="/skin/collection" element={<CollectionPage current={currentLangData} />} />
        <Route path="/skin/collection/:userId" element={<CollectionPage current={currentLangData} />} />
        <Route path="/skin/collection/:userId/:collectionId" element={<CollectionPage current={currentLangData} />} />
        <Route path="/skin/orders" element={<OrdersPage current={currentLangData} />} />
        <Route path="/profile" element={<ProfilePage current={currentLangData} />} />
        <Route path="/pro" element={<ProPage current={currentLangData} />} />
        <Route path="/public" element={<Navigate to="/public/about" replace />} />
        <Route path="/public/:section" element={<PublicPage current={currentLangData} />} />
        <Route path="/public/blog/:id" element={<ArticlePage current={currentLangData} />} />
        <Route path="/skin/privacy" element={<PrivacyPolicyPage current={currentLangData} />} />
        <Route path="/skin/tos" element={<TermsOfServicePage current={currentLangData} />} />
        <Route path="/skin/refund-policy" element={<ShippingRefundPolicyPage current={currentLangData} />} />
        <Route path="/monitor" element={<MonitorPage current={currentLangData} />} />
        <Route path="/skin/monitor" element={<Navigate to={`/monitor${location.search}${location.hash}`} replace />} />
        <Route path="/public/financials" element={<FinancialsPage current={currentLangData} />} />
        <Route path="/public/fixed-assets" element={<FixedAssetsPage current={currentLangData} />} />
        <Route path="/public/ledger" element={<LedgerPage current={currentLangData} />} />
        <Route path="/skin/open/*" element={<LegacyOpenRedirect />} />
        <Route path="/pet" element={<PetRedirect />} />
        <Route path="/pet/discover" element={<PetLibraryPage current={currentLangData} />} />
        <Route path="/pet/mine" element={<PetLibraryPage current={currentLangData} mine />} />
        <Route path="/pet/apps" element={<PetAppsPage current={currentLangData} />} />
        <Route path="/pet/generate" element={PetGeneratePage ? <PetGeneratePage current={currentLangData} /> : <PetRedirect />} />
        <Route path="/pet/edit" element={<PetRedirect />} />
        <Route path="/pet/dog" element={<PetPage current={currentLangData} />} />
        <Route path="/pet/cat" element={<PetPage current={currentLangData} />} />
        <Route path="/pet/:userId" element={<PetLibraryPage current={currentLangData} />} />
        <Route path="/pet/*" element={<PetRedirect />} />
        <Route path="/figure" element={<FigureRedirect />} />
        <Route path="/figure/3dprint" element={<FigurePrintPage current={currentLangData} />} />
        <Route path="/figure/origami" element={<FigureOrigamiPage current={currentLangData} />} />
        <Route path="/figure/3dprint/pet" element={<PetFigurePage current={currentLangData} print />} />
        <Route path="/figure/origami/pet" element={<PetFigurePage current={currentLangData} />} />
        <Route path={FIGURE_PRINT_TERMS.legacyPath} element={<FigurePrintTermsPage />} />
        <Route path="/figure/manage" element={<FigureManagePage current={currentLangData} />} />
        <Route path="/figure/:category" element={<FigurePage current={currentLangData} />} />
        <Route path="/space/app" element={<SpaceAppRedirect />} />
        <Route path="/space/app/*" element={<SpaceAppRedirect />} />
        <Route path="/space/intro" element={<SpacePage current={currentLangData} />} />
        <Route path="/space/login" element={<SpaceLoginPage current={currentLangData} />} />
        <Route path="/space/authorize" element={<SpaceAuthorizePage current={currentLangData} />} />
        {import.meta.env.DEV && (
          <>
            <Route path="/space/terrain-lab" element={<TerrainLabPage />} />
            <Route path="/terrain-lab" element={<TerrainLabPage />} />
          </>
        )}
        <Route path="/space" element={<SpaceIntroRedirect />} />
        <Route path="/space/*" element={<SpaceIntroRedirect />} />
      </Routes>
    </RouteTransition>
  )

  const isStandaloneLab = Boolean(import.meta.env.DEV && (normalizedPath === '/space/terrain-lab' || normalizedPath === '/terrain-lab'))
  if (isPolicyPage || isStandaloneLab) {
    return routes
  }

  return (
    <Layout lang={isSpaceLandingPage ? 'en' : lang} setLang={setLang} isAuto={isSpaceLandingPage ? false : isAuto} setIsAuto={setIsAuto} current={currentLangData}>
      {routes}
    </Layout>
  )
}

function App() {
  const [isAuto, setIsAuto] = useState<boolean>(getStoredIsAuto)

  const [lang, setLang] = useState<LangKey>(getPreferredLang)

  const [currentLangData, setCurrentLangData] = useState<LangData | null>(null)

  useEffect(() => {
    savePreference('isAuto', JSON.stringify(isAuto))
  }, [isAuto])

  useEffect(() => {
    savePreference('lang', lang)
  }, [lang])

  useEffect(() => {
    let active = true
    const loadData = async () => {
      const data = await loadLangData(lang).catch(() => english)
      if (active) setCurrentLangData(data)
    }
    loadData()
    return () => {
      active = false
    }
  }, [lang])

  if (!currentLangData) {
    return usesInlineLoading(window.location) ? null : <LoadingPlaceholder />
  }

  const handleSetIsAuto = (auto: boolean) => {
    setIsAuto(auto)
    if (auto) {
      setLang(getSystemLang())
    }
  }

  return (
    <BrowserRouter>
      <AppContent
        currentLangData={currentLangData}
        lang={lang}
        setLang={setLang}
        isAuto={isAuto}
        setIsAuto={handleSetIsAuto}
      />
    </BrowserRouter>
  )
}

export default App
