import { useRef } from 'react'
import { useAnalyticsExposure } from '../hooks/useAnalyticsExposure'
import { track } from '../utils/analytics'
import { PageContainer } from '../components/PageContainer';
import { Footer } from '../components/Footer';
import { useState, useEffect, lazy, Suspense } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { getHtmlLang, isLangKey, type LangData, type LangKey } from '../constants/lang'
import { LoadingSpinner } from '../components/LoadingPlaceholder'

import { SEO } from '../components/SEO';

const ArticleMarkdown = lazy(() => import('../components/ArticleMarkdown').then(m => ({ default: m.ArticleMarkdown })))

const ARTICLE_UI_LABELS: Record<LangKey, { backToBlog: string; loading: string; notFound: string }> = {
    'zh-hans': { backToBlog: '返回博客', loading: '正在加载文章...', notFound: '文章不存在或加载失败。' },
    'zh-hant': { backToBlog: '返回部落格', loading: '正在載入文章...', notFound: '文章不存在或載入失敗。' },
    en: { backToBlog: 'Back to Blog', loading: 'Loading article...', notFound: 'Article not found or failed to load.' },
    ja: { backToBlog: 'ブログに戻る', loading: '記事を読み込み中...', notFound: '記事が見つからないか、読み込みに失敗しました。' },
    ko: { backToBlog: '블로그로 돌아가기', loading: '게시글을 불러오는 중...', notFound: '게시글을 찾을 수 없거나 불러오지 못했습니다.' },
    es: { backToBlog: 'Volver al blog', loading: 'Cargando artículo...', notFound: 'No se encontró el artículo o falló la carga.' },
    ru: { backToBlog: 'Назад в блог', loading: 'Загрузка статьи...', notFound: 'Статья не найдена или не удалось загрузить.' },
    fr: { backToBlog: 'Retour au blog', loading: 'Chargement de l’article...', notFound: 'Article introuvable ou échec du chargement.' },
    de: { backToBlog: 'Zurück zum Blog', loading: 'Artikel wird geladen...', notFound: 'Artikel nicht gefunden oder Laden fehlgeschlagen.' },
}

const VALID_ARTICLE_SLUG = /^[a-z0-9-]+$/i

function isValidArticleSlug(id: string | undefined): id is string {
    return typeof id === 'string' && VALID_ARTICLE_SLUG.test(id)
}

function isMarkdownResponse(response: Response): boolean {
    if (!response.ok) return false
    const rawType = (response.headers.get('content-type') || '').toLowerCase()
    const mime = rawType.split(';')[0].trim()
    if (!mime) return true
    return mime === 'text/markdown' || mime === 'text/x-markdown' || mime === 'text/plain'
}

function EndOfArticle({ slug }: { slug: string }) {
    const marker = useRef<HTMLSpanElement>(null)
    useAnalyticsExposure(slug, () => track('blog_read'), marker)
    return <span ref={marker} className="block h-px" aria-hidden="true" />
}

interface ArticlePageProps {
    current: LangData
}

export function ArticlePage({ current }: ArticlePageProps) {
    const { id } = useParams<{ id: string }>()
    const navigate = useNavigate()
    const [content, setContent] = useState<string>('')
    const [resolvedLang, setResolvedLang] = useState<string>(current.lang)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState(false)

    useEffect(() => {
        if (!isValidArticleSlug(id)) {
            setContent('')
            setError(true)
            setLoading(false)
            return
        }

        let active = true
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
        const safeId = encodeURIComponent(id)
        const fetchArticle = async () => {
            setLoading(true)
            setError(false)
            try {
                // Try localized markdown first, fall back to Simplified Chinese for zh-hant, then English, then unlocalized default.
                const candidates: { url: string; lang: string }[] = [
                    { url: `/articles/${safeId}.${current.lang}.md`, lang: current.lang },
                ]
                if (current.lang === 'zh-hant') {
                    candidates.push({ url: `/articles/${safeId}.zh-hans.md`, lang: 'zh-hans' })
                }
                if (current.lang !== 'en') {
                    candidates.push({ url: `/articles/${safeId}.en.md`, lang: 'en' })
                }
                candidates.push({ url: `/articles/${safeId}.md`, lang: current.lang })

                let matchedText: string | null = null
                let matchedLang = current.lang
                for (const candidate of candidates) {
                    const response = await fetch(candidate.url, controller ? { signal: controller.signal } : undefined)
                    if (isMarkdownResponse(response)) {
                        matchedText = await response.text()
                        matchedLang = candidate.lang
                        break
                    }
                }

                if (!active) return
                if (matchedText !== null) {
                    setContent(matchedText)
                    setResolvedLang(matchedLang)
                } else {
                    setError(true)
                }
            } catch {
                if (active) setError(true)
            } finally {
                if (active) setLoading(false)
            }
        }

        void fetchArticle()
        return () => {
            active = false
            controller?.abort()
        }
    }, [id, current.lang])

    const ui = isLangKey(current.lang) ? ARTICLE_UI_LABELS[current.lang] : ARTICLE_UI_LABELS.en
    const articleInfo = current.public_page?.articles?.list?.find(a => a.id === id)
    const articleTitle = articleInfo?.title || current.public_page?.articles?.title || id
    const articleDesc = articleInfo ? articleInfo.summary : ''
    const articleLangAttr = resolvedLang !== current.lang ? getHtmlLang(resolvedLang) : undefined

    return (
        <PageContainer
            bg="bg-black/60 backdrop-blur-xl"
            animate="animate-in fade-in slide-in-from-bottom-4 duration-500"
            innerPadding="p-10"
        >
            <SEO title={articleTitle} description={articleDesc} ogType="article" />

            {/* Navigation */}
            <button
                onClick={() => navigate('/public/blog')}
                className={`flex items-center gap-2 text-white/50 hover:text-green-500 transition-colors self-start group cursor-pointer ${current.fontClass}`}
            >
                <Icon icon="pixelarticons:arrow-left" aria-hidden="true" className="text-xl transform group-hover:-translate-x-1 transition-transform" />
                <span className="text-xs uppercase tracking-widest">{ui.backToBlog}</span>
            </button>

            {loading ? (
                <div className="flex-1 flex flex-col items-center justify-center gap-4">
                    <LoadingSpinner />
                    <span className={`text-xs text-white/40 ${current.fontClass}`}>{ui.loading}</span>
                </div>
            ) : error ? (
                <div className="flex-1 flex flex-col items-center justify-center gap-4">
                    <Icon icon="pixelarticons:close-box" aria-hidden="true" className="text-4xl text-red-500/40" />
                    <span className={`text-sm text-white/60 ${current.fontClass}`}>{ui.notFound}</span>
                </div>
            ) : (
                <article lang={articleLangAttr} className={`prose prose-invert max-w-none ${current.fontClass}`}>
                    <Suspense fallback={<div className={`text-white/40 text-sm ${current.fontClass}`}>{ui.loading}</div>}>
                        <ArticleMarkdown content={content} allowRawHtml />
                        {articleInfo && <EndOfArticle slug={articleInfo.id} />}
                    </Suspense>
                </article>
            )}

            <Footer current={current} />
        </PageContainer>
    )
}
