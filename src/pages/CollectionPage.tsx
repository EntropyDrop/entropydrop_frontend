import { getAuthSessionKey } from '../utils/authSession'
import { useSkinLicensePolicy } from '../hooks/useSkinLicensePolicy'
import { useCollectionMoveTargets } from '../hooks/useCollectionMoveTargets'
import { useLatestRequest } from '../hooks/useLatestRequest'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { useAuthSession } from '../hooks/useAuthSession'
import { PageContainer } from '../components/PageContainer';
import { Footer } from '../components/Footer';
import { Icon } from '@iconify/react'
import { useState, useEffect, useLayoutEffect, useRef, useCallback, useEffectEvent } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate, useSearchParams, useParams } from 'react-router-dom'
import { type LangData } from '../constants/lang'
import { SEO } from '../components/SEO'
import { Skin2DImg } from '../components/Skin2DImg'
import { AnimatePresence, motion } from 'framer-motion'
import { lazyPreview } from '../components/lazyPreview'
import { showError } from '../utils/alert'
import { LoadingPlaceholder } from '../components/LoadingPlaceholder'
import { apiFetch, apiJson, apiResponseJson } from '../utils/api'
import { extractApiErrorMessage } from '../utils/apiError'
import { drawNormalizedSkinToCanvas } from '../utils/skin64'
import { CollectionUploadPicker } from '../components/CollectionUploadPicker'
import { SkinAvatarImage } from '../components/SkinAvatarImage'
import { GenerationSignIn } from './GenerationSignIn'

const MCModal = lazyPreview(() => import('../components/MCModal').then(m => m.MCModal))

const UPLOAD_LICENSE_DISMISSED_KEY = 'collection_upload_license_dismissed'
const DELETE_SKIN_PERMANENT_DISMISSED_KEY = 'collection_delete_skin_permanent_dismissed'
const REMOVE_SKIN_SHORTCUT_DISMISSED_KEY = 'collection_remove_skin_shortcut_dismissed'
const REMOVE_LIKED_SKIN_DISMISSED_KEY = 'collection_remove_liked_skin_dismissed'

function isCollectionPromptDismissed(key: string): boolean {
    try {
        return typeof localStorage !== 'undefined' && localStorage.getItem(key) === '1'
    } catch {
        return false
    }
}

function dismissCollectionPrompt(key: string): void {
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(key, '1')
        }
    } catch {
        // Ignore storage write errors (e.g. private browsing restrictions).
    }
}

interface CollectionConfirmDialogProps {
    title: string
    message: string
    dismissKey?: string
    isUploadConfirmation: boolean
    uploadPolicy: { ready: boolean; code: string; reload: () => void }
    current: LangData
    onClose: () => void
    onConfirm: () => void
}

function CollectionConfirmDialog({
    title,
    message,
    dismissKey,
    isUploadConfirmation,
    uploadPolicy,
    current,
    onClose,
    onConfirm,
}: CollectionConfirmDialogProps) {
    const dialogRef = useRef<HTMLDialogElement>(null)
    const [dontShowAgain, setDontShowAgain] = useState(false)

    useEffect(() => {
        const element = dialogRef.current
        if (!element) return
        element.showModal()
        return () => element.close()
    }, [])

    return createPortal(
        <dialog
            ref={dialogRef}
            onCancel={event => {
                event.preventDefault()
                onClose()
            }}
            aria-labelledby="collection-confirm-title"
            aria-describedby="collection-confirm-message"
            className="m-auto w-[calc(100%-2rem)] max-w-sm max-h-[90dvh] overflow-y-auto bg-[#1a1a1a] border-2 border-white/10 p-6 text-white shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm z-[1000000]"
        >
            <div className="flex flex-col gap-5">
                <h3 id="collection-confirm-title" className={`text-white text-xl m-0 ${current.fontClass}`}>
                    {title}
                </h3>

                <p id="collection-confirm-message" className={`text-white/60 text-sm whitespace-pre-wrap m-0 ${current.fontClass}`}>
                    {message}
                </p>

                {isUploadConfirmation && !uploadPolicy.ready && (
                    <div className="flex flex-col gap-2">
                        <p
                            role={uploadPolicy.code === 'unavailable' ? 'alert' : 'status'}
                            className={`m-0 text-xs text-white/55 ${current.fontClass}`}
                        >
                            {uploadPolicy.code === 'unavailable'
                                ? current.skinLicense.unavailableDescription
                                : current.skinLicense.loading}
                        </p>
                        {uploadPolicy.code === 'unavailable' && (
                            <button
                                type="button"
                                onClick={uploadPolicy.reload}
                                className={`self-start px-3 py-1 border border-orange-400/40 bg-orange-500/10 hover:bg-orange-500/20 text-orange-200 text-xs cursor-pointer transition-colors ${current.fontClass}`}
                            >
                                {current.collection.retry}
                            </button>
                        )}
                    </div>
                )}

                {dismissKey && (
                    <label
                        htmlFor="collection-confirm-dont-show-again"
                        className={`inline-flex min-h-11 cursor-pointer select-none items-center gap-2.5 text-xs text-white/75 hover:text-white ${current.fontClass}`}
                    >
                        <input
                            id="collection-confirm-dont-show-again"
                            type="checkbox"
                            checked={dontShowAgain}
                            onChange={event => setDontShowAgain(event.target.checked)}
                            className="m-0 h-4 w-4 shrink-0 cursor-pointer accent-[#4ea632] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#84c96b]"
                        />
                        <span>{current.figurePrint.dontShowAgain}</span>
                    </label>
                )}

                <div className="flex gap-3 justify-end mt-1">
                    <button
                        type="button"
                        autoFocus={!isUploadConfirmation}
                        onClick={onClose}
                        className={`px-4 py-2 text-white/40 hover:text-white text-xs cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${current.fontClass}`}
                    >
                        {current.modal.cancel}
                    </button>
                    <button
                        type="button"
                        autoFocus={isUploadConfirmation}
                        onClick={() => {
                            if (isUploadConfirmation && !uploadPolicy.ready) return
                            if (dismissKey && dontShowAgain) dismissCollectionPrompt(dismissKey)
                            onConfirm()
                            onClose()
                        }}
                        disabled={isUploadConfirmation && !uploadPolicy.ready}
                        className={`disabled:opacity-40 disabled:cursor-not-allowed px-6 py-2 bg-red-800 hover:bg-red-600 text-white border-2 border-black cursor-pointer text-xs transition-all active:translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${current.fontClass}`}
                    >
                        {current.modal.confirm}
                    </button>
                </div>
            </div>
        </dialog>,
        document.body,
    )
}

interface Collection {
    id: number | string
    name: string
    is_public: boolean
    item_count: number
    original_creation: boolean
    user_id?: number | string
    previews?: Pick<CollectionItem, 'id' | 'data'>[]
}

interface CollectionItem {
    id: number | string
    collection_id: number | string
    name: string
    type: string
    log_id?: string
    data: {
        is_public?: boolean
        url?: string
        preview?: string
        result?: string
        result_render_2d?: string
    }
}

interface CollectionResult<T> {
    items: T[]
    original_items?: Collection[]
    page: number
    total_pages: number
    total: number
}

// Removing the last entry can leave either a folder or its contents past the last page.
async function loadCollectionPage<T>(buildUrl: (page: number) => string, page: number, signal: AbortSignal) {
    const read = async (value: number) => {
        const result = await apiJson<CollectionResult<T>>(buildUrl(value), { signal, skipGlobalError: true })
        if (!Array.isArray(result.items)) throw new Error('Invalid collection response')
        return result
    }
    const result = await read(page)
    if (result.items.length || page <= 1) return result
    return read(Math.max(1, Math.min(page - 1, result.total_pages || 1)))
}

interface UploadedCollectionItem {
    id?: number | string
    log_id?: number | string
    name?: string
    result_url?: string
    data?: CollectionItem['data']
}

interface CollectionPageProps {
    current: LangData
}

interface CollectionOwner {
    id: string
    username: string | null
    picture: string | null
    skin_url: string | null
}

export function CollectionPage({ current }: CollectionPageProps) {
    const authSession = useAuthSession();
    const navigate = useNavigate()
    const { userId, collectionId: pathCollectionId } = useParams()
    const { user: currentUser } = useCurrentUser()
    const myUserId = currentUser ? String(currentUser.id) : null
    const isOwnCollectionPage = Boolean(myUserId && (!userId || userId === myUserId))
    const isOtherCollectionPage = Boolean(userId && userId !== myUserId)
    const [ownerSnapshot, setOwnerSnapshot] = useState<{
        session: string; userId: string; profile: CollectionOwner
    } | null>(null)
    const collectionOwner = ownerSnapshot?.session === authSession && ownerSnapshot?.userId === userId
        ? ownerSnapshot.profile : null
    const ownerName = collectionOwner?.username?.trim() || userId || ''
    const pageTitle = isOtherCollectionPage
        ? current.collection.ownerTitle.replace('{name}', () => ownerName)
        : current.collection.title
    const pageSubtitle = isOtherCollectionPage ? current.collection.ownerSubtitle : current.collection.subtitle
    const publicCreationsName = isOtherCollectionPage ? current.collection.ownerCreations : current.collection.creationsPublic
    const isPro = currentUser?.is_pro === true
    const [searchParams] = useSearchParams()
    const sharedId = searchParams.get('id')
    const [publicCollections, setPublicCollections] = useState<Collection[]>([])
    const [privateCollections, setPrivateCollections] = useState<Collection[]>([])
    const [originalCollections, setOriginalCollections] = useState<Collection[]>([])
    const [currentCollection, setCurrentCollection] = useState<Collection | null>(null)
    const canManageCurrentCollection = Boolean(currentCollection && authSession && isOwnCollectionPage &&
        String(currentCollection.id) === String(pathCollectionId || sharedId) &&
        String(currentCollection.user_id) === myUserId)
    const canUploadToCurrentCollection = Boolean(currentCollection && canManageCurrentCollection && (
        ['creations_public', 'creations_private'].includes(String(currentCollection.id)) || !currentCollection.original_creation
    ))
    const [isLoadingCollection, setIsLoadingCollection] = useState(false)
    const [items, setItems] = useState<CollectionItem[]>([])
    const [selectedItem, setSelectedItem] = useState<CollectionItem | null>(null)
    const [loadingCount, setLoadingCount] = useState(0)
    const isLoading = loadingCount > 0
    const [loadStatus, setLoadStatus] = useState<Partial<Record<'public' | 'private' | 'items', 'loaded' | 'failed'>>>({})
    const [retryCount, setRetryCount] = useState(0)
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
    const [confirmModal, setConfirmModal] = useState<{
        isOpen: boolean;
        title: string;
        message: string;
        onConfirm: () => void;
        uploadIsPublic?: boolean;
        dismissKey?: string;
    }>({ isOpen: false, title: '', message: '', onConfirm: () => { } })
    const isUploadConfirmation = confirmModal.uploadIsPublic !== undefined;
    const uploadPolicy = useSkinLicensePolicy({ operation: 'save',
        isPublic: confirmModal.uploadIsPublic, enabled: confirmModal.isOpen && isUploadConfirmation })
    const [newCollectionName, setNewCollectionName] = useState('')
    const [isNewCollectionPublic, setIsNewCollectionPublic] = useState(true)
    const [isMoveModalOpen, setIsMoveModalOpen] = useState(false)
    const [itemToMove, setItemToMove] = useState<CollectionItem | null>(null)
    const canMoveItem = isMoveModalOpen && canUploadToCurrentCollection && !!itemToMove && typeof itemToMove.data.is_public === 'boolean' &&
        String(itemToMove.collection_id) === String(currentCollection?.id)
    const moveCollections = useCollectionMoveTargets({
        enabled: canMoveItem, sourceCollectionId: currentCollection?.id, skinIsPublic: itemToMove?.data.is_public,
    })
    useEffect(() => {
        setIsMoveModalOpen(false)
        setItemToMove(null)
    }, [authSession, pathCollectionId, sharedId])
    const [isUploadPickerOpen, setIsUploadPickerOpen] = useState(false)
    const [uploadPickerTab, setUploadPickerTab] = useState<'public' | 'private'>('public')
    const [uploadPickerCollections, setUploadPickerCollections] = useState<Collection[]>([])
    const [selectedUploadCollection, setSelectedUploadCollection] = useState<Collection | null>(null)
    const [uploadPickerPage, setUploadPickerPage] = useState(1)
    const [uploadPickerTotalPages, setUploadPickerTotalPages] = useState(1)
    const [isLoadingUploadPicker, setIsLoadingUploadPicker] = useState(false)
    const homeUploadInputRef = useRef<HTMLInputElement>(null)

    // Rename state
    const [isRenameModalOpen, setIsRenameModalOpen] = useState(false)
    const [collectionToRename, setCollectionToRename] = useState<Collection | null>(null)
    const [renameCollectionName, setRenameCollectionName] = useState('')

    // Pagination for Collections
    const [publicColPage, setPublicColPage] = useState(1)
    const [privateColPage, setPrivateColPage] = useState(1)
    const [publicColTotalPages, setPublicColTotalPages] = useState(0)
    const [privateColTotalPages, setPrivateColTotalPages] = useState(0)

    // Pagination for Items
    const [itemPage, setItemPage] = useState(1)
    const [itemTotalPages, setItemTotalPages] = useState(0)
    const [totalItems, setTotalItems] = useState(0)

    // Filters
    const [filterName, setFilterName] = useState('')
    const [filterMode, setFilterMode] = useState('')
    const [searchInput, setSearchInput] = useState('')
    const [modeInput, setModeInput] = useState('')

    // Request scoping & in-flight mutation locks
    const itemsRequests = useLatestRequest()
    const publicColRequests = useLatestRequest()
    const privateColRequests = useLatestRequest()
    const creatingCollectionRef = useRef(false)
    const [isCreatingCollection, setIsCreatingCollection] = useState(false)
    const renamingCollectionRef = useRef(false)
    const [isRenamingCollection, setIsRenamingCollection] = useState(false)
    const movingItemRef = useRef(false)
    const [isMovingItem, setIsMovingItem] = useState(false)
    const deletingCollectionIdsRef = useRef(new Set<string>())
    const deletingItemIdsRef = useRef(new Set<string>())

    const routeViewKey = JSON.stringify([authSession ?? null, userId ?? null, pathCollectionId ?? null, sharedId ?? null])
    const [prevRouteViewKey, setPrevRouteViewKey] = useState(routeViewKey)
    if (prevRouteViewKey !== routeViewKey) {
        setPrevRouteViewKey(routeViewKey)
        setLoadStatus({})
        setSelectedItem(null)
        setFilterName('')
        setFilterMode('')
        setSearchInput('')
        setModeInput('')
        setItemPage(1)
    }

    const activeRouteKeyRef = useRef(routeViewKey)
    useLayoutEffect(() => {
        activeRouteKeyRef.current = routeViewKey
    }, [routeViewKey])

    useEffect(() => {
        if (!authSession || !myUserId || !userId || userId === myUserId) return
        const controller = new AbortController()
        const loadOwner = async () => {
            const response = await apiFetch(`/api/users/${encodeURIComponent(userId)}/profile`, {
                signal: controller.signal, auth: 'required', skipGlobalError: true,
            })
            if (!response.ok) return
            const profile: CollectionOwner = await apiResponseJson(response)
            if (!controller.signal.aborted && String(profile.id) === userId) {
                setOwnerSnapshot({ session: authSession, userId, profile })
            }
        }
        void loadOwner().catch(error => {
            if (!controller.signal.aborted) console.error('Failed to load collection owner', error)
        })
        return () => controller.abort()
    }, [authSession, myUserId, userId])

    const fetchCollections = useCallback(async (page: number = 1, targetUserId?: string, isPublic?: boolean) => {
        const isMe = !targetUserId || targetUserId === myUserId;
        const scopeKey = isPublic === false ? 'private' : 'public'
        const scope = isPublic === false ? privateColRequests : publicColRequests;
        const ticket = scope.begin();

        const buildUrl = (requestedPage: number) => {
            let url = isMe ? `/api/collections?page=${requestedPage}&page_size=12` : `/api/users/${encodeURIComponent(targetUserId)}/collections?page=${requestedPage}&page_size=12`;
            if (isPublic !== undefined) {
                url += `&is_public=${isPublic}`
            }
            return url;
        };

        setLoadingCount(count => count + 1)
        try {
            const data = await loadCollectionPage<Collection>(buildUrl, page, ticket.signal)
            if (!ticket.isCurrent()) return
            setLoadStatus(previous => ({ ...previous, [scopeKey]: 'loaded' }))
            if (isPublic === true) {
                setPublicCollections(data.items)
                setPublicColTotalPages(data.total_pages)
                setPublicColPage(data.page)
            } else if (isPublic === false) {
                setPrivateCollections(data.items)
                setPrivateColTotalPages(data.total_pages)
                setPrivateColPage(data.page)
            } else {
                setPublicCollections(data.items.filter((c: Collection) => c.is_public))
                setPrivateCollections(data.items.filter((c: Collection) => !c.is_public))
            }

            // Later custom pages omit the default collections.
            if (data.page === 1 && Array.isArray(data.original_items)) {
                setOriginalCollections(data.original_items)
            }
        } catch (e) {
            if (!ticket.isCurrent()) return
            setLoadStatus(previous => ({ ...previous, [scopeKey]: 'failed' }))
            console.error('Failed to fetch collections', e)
        } finally {
            setLoadingCount(count => Math.max(0, count - 1))
        }
    }, [myUserId, publicColRequests, privateColRequests])

    const fetchItems = useCallback(async (collectionId: number | string, page: number = 1, targetUserId?: string) => {
        const ticket = itemsRequests.begin()
        setLoadingCount(count => count + 1)

        const uid = targetUserId ?? (collectionId === 'liked' || collectionId === 'creations_private' ? myUserId : userId);
        const buildUrl = (requestedPage: number) => {
            const params = new URLSearchParams({
                collection_id: String(collectionId),
                page: String(requestedPage),
                page_size: '24',
            })
            if (uid != null && uid !== '') params.set('user_id', String(uid))
            if (filterName) params.set('name', filterName)
            if (filterMode) params.set('mode', filterMode)
            return `/api/collections/items?${params.toString()}`
        }

        try {
            const data = await loadCollectionPage<CollectionItem>(buildUrl, page, ticket.signal)
            if (!ticket.isCurrent()) return
            setLoadStatus(previous => ({ ...previous, items: 'loaded' }))
            setItems(data.items)
            setItemTotalPages(data.total_pages)
            setItemPage(data.page)
            setTotalItems(data.total)
        } catch (e) {
            if (!ticket.isCurrent()) return
            setLoadStatus(previous => ({ ...previous, items: 'failed' }))
            console.error('Failed to fetch items', e)
        } finally {
            setLoadingCount(count => Math.max(0, count - 1))
        }
    }, [myUserId, userId, filterName, filterMode, itemsRequests])

    useEffect(() => {
        itemsRequests.cancel()
        publicColRequests.cancel()
        privateColRequests.cancel()
        setPublicCollections([])
        setPrivateCollections([])
        setOriginalCollections([])
        setItems([])
        setCurrentCollection(null)
        setSelectedItem(null)
        setPublicColPage(1)
        setPrivateColPage(1)
        setItemPage(1)
        setIsCreateModalOpen(false)
        setIsRenameModalOpen(false)
        setIsUploadPickerOpen(false)
        setConfirmModal({ isOpen: false, title: '', message: '', onConfirm: () => {} })
    }, [authSession, userId, itemsRequests, publicColRequests, privateColRequests])

    useEffect(() => {
        if (!isUploadPickerOpen) return
        let isCancelled = false

        const fetchUploadTargets = async () => {
            setIsLoadingUploadPicker(true)
            try {
                const isPublic = uploadPickerTab === 'public'
                const response = await apiFetch(`/api/collections?page=${uploadPickerPage}&page_size=6&is_public=${isPublic}&show_original_creation=false`)
                if (isCancelled) return
                if (!response.ok) {
                    setUploadPickerCollections([])
                    setUploadPickerTotalPages(1)
                    return
                }

                const data = await apiResponseJson(response)
                if (isCancelled) return
                setUploadPickerCollections((data.items || []).filter((collection: Collection) => !collection.original_creation))
                setUploadPickerPage(data.page || uploadPickerPage)
                setUploadPickerTotalPages(Math.max(1, data.total_pages || 1))
            } catch (error) {
                if (!isCancelled) {
                    console.error('Failed to fetch upload target collections', error)
                    setUploadPickerCollections([])
                    setUploadPickerTotalPages(1)
                }
            } finally {
                if (!isCancelled) setIsLoadingUploadPicker(false)
            }
        }

        void fetchUploadTargets()
        return () => {
            isCancelled = true
        }
    }, [isUploadPickerOpen, uploadPickerPage, uploadPickerTab])

    // Cache updates do not trigger route loads; read the latest metadata when a route loads.
    const findRouteCollection = useEffectEvent((id: string, ownerId: string) =>
        [currentCollection, ...publicCollections, ...privateCollections, ...originalCollections].find(collection =>
            collection && String(collection.id) === id && String(collection.user_id) === ownerId));

    useEffect(() => {
        // Resolve ownership first so an early public-only response cannot
        // overwrite the owner's liked and private collections.
        if (!authSession || !myUserId) return;

        // 2. Handle automatic redirect to /skin/collection/{myUserId} (preserve shared ?id= links)
        if (!userId && !sharedId && myUserId) {
            navigate(`/skin/collection/${myUserId}`, { replace: true });
            return;
        }

        // 3. Handle data fetching based on params
        const controller = new AbortController()
        setIsLoadingCollection(false)
        if (userId) {
            if (pathCollectionId) {
                const ownerId = pathCollectionId === 'liked' || pathCollectionId === 'creations_private' ? myUserId : userId;
                {
                    const found = findRouteCollection(pathCollectionId, ownerId);

                    if (found) {
                        setCurrentCollection(found);
                    } else {
                        setCurrentCollection(null);
                        const defaultName = pathCollectionId === 'liked' ? current.collection.myLikes
                            : pathCollectionId === 'creations_public' ? publicCreationsName
                            : pathCollectionId === 'creations_private' ? current.collection.creationsPrivate : null;
                        if (defaultName) {
                            setCurrentCollection({
                                id: pathCollectionId, name: defaultName, item_count: 0, original_creation: true,
                                is_public: pathCollectionId === 'creations_public',
                                user_id: pathCollectionId === 'creations_public' ? userId : myUserId,
                            });
                        } else {
                            setIsLoadingCollection(true);
                            // A direct link has no cached collection metadata. Resolve its owner and
                            // visibility before allowing uploads, including collections on later pages.
                            const loadCollection = async () => {
                                const baseUrl = userId === myUserId ? '/api/collections' : `/api/users/${userId}/collections`;
                                let page = 1;
                                let totalPages = 1;
                                do {
                                    const response = await apiFetch(`${baseUrl}?page=${page}&page_size=100&show_original_creation=false`, { signal: controller.signal });
                                    if (!response.ok) return;
                                    const data = await apiResponseJson(response);
                                    if (controller.signal.aborted) return;
                                    const collection = (data.items as Collection[]).find(candidate => String(candidate.id) === String(pathCollectionId));
                                    if (collection) {
                                        setCurrentCollection(collection);
                                        return;
                                    }
                                    totalPages = data.total_pages;
                                    page += 1;
                                } while (page <= totalPages);
                            };
                            void loadCollection().catch(error => {
                                if (!controller.signal.aborted) console.error('Failed to load collection details', error);
                            }).finally(() => {
                                if (!controller.signal.aborted) setIsLoadingCollection(false);
                            });
                        }
                    }
                }
                void fetchItems(pathCollectionId, itemPage, userId);
            } else {
                // List view
                setCurrentCollection(null);
                if (userId === myUserId) {
                    void fetchCollections(publicColPage, userId, true);
                    void fetchCollections(privateColPage, userId, false);
                } else {
                    void fetchCollections(publicColPage, userId, true);
                }
            }
        }
        return () => {
            controller.abort()
            itemsRequests.cancel()
            publicColRequests.cancel()
            privateColRequests.cancel()
        }
    }, [retryCount, authSession, userId, pathCollectionId, sharedId, myUserId, publicColPage, privateColPage, itemPage, fetchItems, fetchCollections, itemsRequests, publicColRequests, privateColRequests, navigate, current.collection.myLikes, publicCreationsName, current.collection.creationsPrivate]);

    useEffect(() => {
        if (!sharedId || !authSession) return
        setCurrentCollection({ id: sharedId, name: current.collection.publicCollection, is_public: true, item_count: 0, original_creation: false });
        void fetchItems(sharedId, itemPage, undefined);
        return () => itemsRequests.cancel()
    }, [retryCount, authSession, sharedId, itemPage, current.collection.publicCollection, fetchItems, itemsRequests]);

    const renderPreviewStack = (previews?: Pick<CollectionItem, 'id' | 'data'>[]) => {
        if (!previews || previews.length === 0) return null;
        return (
            <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
                {previews.slice(0, 3).map((item, idx) => (
                    <Skin2DImg
                        key={idx}
                        src={item.data.result || item.data.url || ''}
                        className="absolute w-[85%] h-[85%] object-contain drop-shadow-2xl transition-transform group-hover:scale-105"
                        style={{
                            transform: `translate(${idx * 40 - (previews.length - 1) * 20}px, ${idx * 10 - (previews.length - 1) * 6}px)`,
                            zIndex: 10 - idx,
                            opacity: 1 - idx * 0.25,
                        }}
                    />
                ))}
            </span>
        );
    };

    const refreshCollectionSummaryAfterUpload = (collection: Collection, uploadedItem: UploadedCollectionItem) => {
        if (currentCollection && String(currentCollection.id) === String(collection.id)) {
            void fetchItems(collection.id, itemPage)
            return
        }

        const preview = {
            id: uploadedItem.log_id || uploadedItem.id || `${Date.now()}`,
            data: uploadedItem.data || { result: uploadedItem.result_url }
        }
        const updateCollection = (candidate: Collection) => ({
            ...candidate,
            item_count: candidate.item_count + 1,
            previews: [preview, ...(candidate.previews || [])].slice(0, 3)
        })
        const sourceCollectionId = collection.is_public ? 'creations_public' : 'creations_private'

        setOriginalCollections(collections => collections.map(candidate =>
            String(candidate.id) === sourceCollectionId ? updateCollection(candidate) : candidate
        ))

        if (!collection.original_creation) {
            const updateTarget = (collections: Collection[]) => collections.map(candidate =>
                String(candidate.id) === String(collection.id) ? updateCollection(candidate) : candidate
            )
            if (collection.is_public) {
                setPublicCollections(updateTarget)
            } else {
                setPrivateCollections(updateTarget)
            }
        }
    }

    const linkUploadedItem = async (collection: Collection, data: UploadedCollectionItem, name: string, retry = false) => {
        const logId = data.log_id || data.id
        const collectionId = String(collection.id)
        if (!logId || getAuthSessionKey() !== authSession) return
        try {
            // A lost response can still mean the first link was committed.
            if (retry) {
                const result = await apiFetch(`/api/logs/${logId}/collections`, { skipGlobalError: true })
                if (!result.ok) throw new Error('Membership unavailable')
                const ids: string[] = await apiResponseJson(result)
                if (ids.includes(collectionId)) {
                    refreshCollectionSummaryAfterUpload(collection, data)
                    return
                }
            }
            const response = await apiFetch('/api/collections/items', {
                method: 'POST', skipGlobalError: true,
                body: JSON.stringify({
                    collection_id: collectionId, name, type: 'human_upload',
                    log_id: logId, data: data.data || {},
                }),
            })
            if (!response.ok) throw new Error('Collection link failed')
            refreshCollectionSummaryAfterUpload(collection, data)
        } catch {
            if (getAuthSessionKey() !== authSession) return
            setConfirmModal({
                isOpen: true, title: current.collection.labelDefault,
                message: current.collection.linkUploadFailed.replace('{name}', () => collection.name),
                onConfirm: () => void linkUploadedItem(collection, data, name, true),
            })
        }
    }

    const uploadConfirmedItem = async (file: File, collection: Collection) => {
        const processFile = (url: string): Promise<Blob> => {
            return new Promise((resolve) => {
                const img = new Image();
                img.onload = () => {
                    if (img.width === 64 && img.height === 32) {
                        const canvas = document.createElement('canvas');
                        canvas.width = 64;
                        canvas.height = 64;
                        const ctx = canvas.getContext('2d');
                        if (ctx) {
                            drawNormalizedSkinToCanvas(ctx, img, 64);
                            canvas.toBlob((blob) => {
                                if (blob) resolve(blob);
                                else resolve(file);
                            }, 'image/png');
                            return;
                        }
                    }
                    resolve(file);
                };
                img.onerror = () => resolve(file);
                img.src = url;
            });
        };

        const formData = new FormData();
        const url = URL.createObjectURL(file)
        const finalBlob = await processFile(url).finally(() => URL.revokeObjectURL(url))
        if (getAuthSessionKey() !== authSession) return
        formData.append('file', finalBlob, file.name);
        formData.append('license_consent', 'true');
        formData.append('public_license_consent', String(collection.is_public));

        try {
            let uploadColId = collection.id;
            const isCustom = !['creations_public', 'creations_private'].includes(String(collection.id));
            if (isCustom) {
                uploadColId = collection.is_public ? 'creations_public' : 'creations_private';
            }

            const response = await apiFetch(`/api/collections/${uploadColId}/upload`, {
                method: 'POST',
                body: formData, skipGlobalError: true
            });
            if (response.ok) {
                const data = await apiResponseJson(response) as UploadedCollectionItem;
                if (!data.log_id && !data.id) throw new Error('Missing uploaded skin ID')
                if (isCustom) {
                    await linkUploadedItem(collection, data, data.name || file.name.replace(/\.[^/.]+$/, ''))
                } else {
                    refreshCollectionSummaryAfterUpload(collection, data);
                }
            } else {
                showError(current.collection.uploadFailed);
            }
        } catch {
            if (getAuthSessionKey() === authSession) showError(current.collection.uploadFailed)
        }
    };

    const prepareUpload = async (file: File, collection: Collection) => {
        const isPng = file.type === 'image/png' || (!file.type && /\.png$/i.test(file.name));
        if (!isPng) {
            showError(current.collection.invalidSkinFile);
            return;
        }

        const imageUrl = URL.createObjectURL(file);
        try {
            const img = new Image();
            await new Promise<void>((resolve, reject) => {
                img.onload = () => resolve();
                img.onerror = () => reject(new Error('Invalid skin image'));
                img.src = imageUrl;
            });
            if (img.width !== 64 || (img.height !== 64 && img.height !== 32)) {
                showError(current.collection.invalidSkinFile);
                return;
            }
        } catch {
            showError(current.collection.invalidSkinFile);
            return;
        } finally {
            URL.revokeObjectURL(imageUrl);
        }

        if (file.size > 512 * 1024) {
            showError(current.collection.fileTooLarge);
            return;
        }
        if (!collection.is_public && !isPro) {
            showError(current.collection.privateQuotaExceeded);
            return;
        }
        if (!collection.is_public || isCollectionPromptDismissed(UPLOAD_LICENSE_DISMISSED_KEY)) {
            void uploadConfirmedItem(file, collection);
            return;
        }

        setConfirmModal({
            isOpen: true,
            title: current.collection.uploadLicenseTitle,
            message: current.collection.uploadLicenseMessage,
            uploadIsPublic: true,
            dismissKey: UPLOAD_LICENSE_DISMISSED_KEY,
            onConfirm: () => {
                void uploadConfirmedItem(file, collection);
            }
        });
    }

    const handleUploadItem = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        const collection = currentCollection;
        // Reset immediately so choosing the same file again still triggers change.
        e.target.value = '';
        if (!file || !collection) return;

        void prepareUpload(file, collection)
    };

    const handleHomeUploadItem = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return

        const isPublic = uploadPickerTab === 'public'
        const collection = selectedUploadCollection ?? {
            id: isPublic ? 'creations_public' : 'creations_private',
            name: isPublic ? current.collection.creationsPublic : current.collection.creationsPrivate,
            is_public: isPublic,
            item_count: 0,
            original_creation: true,
            user_id: myUserId || undefined
        }

        setIsUploadPickerOpen(false)
        void prepareUpload(file, collection)
    }

    const handleMoveItem = async (targetCollectionId: string | number) => {
        if (movingItemRef.current || !itemToMove || !canMoveItem || moveCollections.status !== 'ready' ||
            !moveCollections.targets.some(collection => String(collection.id) === String(targetCollectionId))) return;
        const routeKeyAtStart = activeRouteKeyRef.current;
        const sourceColId = currentCollection?.id;
        movingItemRef.current = true;
        setIsMovingItem(true);
        try {
            const response = await apiFetch(`/api/collections/items/${encodeURIComponent(String(itemToMove.id))}/move`, {
                method: 'POST',
                skipGlobalError: true,
                body: JSON.stringify({ target_collection_id: String(targetCollectionId) })
            });
            if (response.ok) {
                setIsMoveModalOpen(false);
                setItemToMove(null);
                if (sourceColId != null && activeRouteKeyRef.current === routeKeyAtStart) {
                    void fetchItems(sourceColId, itemPage);
                }
            } else {
                const errorData = await apiResponseJson(response).catch(() => null);
                showError(extractApiErrorMessage(errorData?.detail, current.collection.moveFailed));
            }
        } catch (e) {
            console.error('Failed to move item', e);
            showError(current.collection.moveFailed);
        } finally {
            movingItemRef.current = false;
            setIsMovingItem(false);
        }
    };

    const handleRenameCollection = async () => {
        if (renamingCollectionRef.current || !collectionToRename || !renameCollectionName.trim()) return
        const routeKeyAtStart = activeRouteKeyRef.current
        renamingCollectionRef.current = true
        setIsRenamingCollection(true)
        try {
            const response = await apiFetch(`/api/collections/${encodeURIComponent(String(collectionToRename.id))}`, {
                method: 'PUT',
                skipGlobalError: true,
                body: JSON.stringify({
                    name: renameCollectionName
                })
            })
            if (response.ok) {
                setIsRenameModalOpen(false)
                setCollectionToRename(null)
                setRenameCollectionName('')
                if (activeRouteKeyRef.current === routeKeyAtStart) {
                    void fetchCollections(publicColPage, myUserId || undefined, true)
                    void fetchCollections(privateColPage, myUserId || undefined, false)
                }
            } else {
                const errData = await apiResponseJson(response).catch(() => null)
                showError(extractApiErrorMessage(errData?.detail, current.collection.renameFailed))
            }
        } catch (e) {
            console.error('Failed to rename collection', e)
            showError(current.collection.renameFailed)
        } finally {
            renamingCollectionRef.current = false
            setIsRenamingCollection(false)
        }
    }

    const handleCreateCollection = async () => {
        if (creatingCollectionRef.current || !newCollectionName.trim()) return
        const routeKeyAtStart = activeRouteKeyRef.current
        creatingCollectionRef.current = true
        setIsCreatingCollection(true)
        try {
            const response = await apiFetch('/api/collections', {
                method: 'POST',
                skipGlobalError: true,
                body: JSON.stringify({
                    name: newCollectionName,
                    is_public: isNewCollectionPublic
                })
            })
            if (response.ok) {
                setIsCreateModalOpen(false)
                setNewCollectionName('')
                if (activeRouteKeyRef.current === routeKeyAtStart) {
                    void fetchCollections(1, myUserId || undefined, true)
                    void fetchCollections(1, myUserId || undefined, false)
                }
            } else {
                const errData = await apiResponseJson(response).catch(() => null)
                showError(extractApiErrorMessage(errData?.detail, current.common.requestFailed))
            }
        } catch (e) {
            console.error('Failed to create collection', e)
            showError(current.common.requestFailed)
        } finally {
            creatingCollectionRef.current = false
            setIsCreatingCollection(false)
        }
    }

    const handleDeleteCollection = async (e: React.MouseEvent, id: number | string) => {
        e.stopPropagation()
        const lockKey = String(id)
        if (deletingCollectionIdsRef.current.has(lockKey)) return
        const routeKeyAtStart = activeRouteKeyRef.current
        const msg = current.collection.confirmDelete
        setConfirmModal({
            isOpen: true,
            title: current.collection.confirmDeleteTitle,
            message: msg,
            onConfirm: async () => {
                if (deletingCollectionIdsRef.current.has(lockKey)) return
                deletingCollectionIdsRef.current.add(lockKey)
                try {
                    const response = await apiFetch(`/api/collections/${encodeURIComponent(lockKey)}`, {
                        method: 'DELETE',
                        skipGlobalError: true,
                    })
                    if (response.ok) {
                        if (activeRouteKeyRef.current === routeKeyAtStart) {
                            void fetchCollections(publicColPage, myUserId || undefined, true)
                            void fetchCollections(privateColPage, myUserId || undefined, false)
                        }
                    } else {
                        const errData = await apiResponseJson(response).catch(() => null)
                        showError(extractApiErrorMessage(errData?.detail, current.common.requestFailed))
                    }
                } catch (e) {
                    console.error('Failed to delete collection', e)
                    showError(current.common.requestFailed)
                } finally {
                    deletingCollectionIdsRef.current.delete(lockKey)
                }
            }
        })
    }

    const handleDeleteItem = async (e: React.MouseEvent, id: CollectionItem['id']) => {
        e.stopPropagation()
        const lockKey = String(id)
        if (deletingItemIdsRef.current.has(lockKey)) return

        const routeKeyAtStart = activeRouteKeyRef.current
        const targetCollectionId = currentCollection?.id
        const currentItemPage = itemPage

        if (targetCollectionId === 'liked') {
            const removeLikedItem = async () => {
                if (deletingItemIdsRef.current.has(lockKey)) return
                deletingItemIdsRef.current.add(lockKey)
                try {
                    const response = await apiFetch(`/api/like/${encodeURIComponent(lockKey)}`, {
                        method: 'POST',
                        skipGlobalError: true,
                    })
                    if (response.ok) {
                        if (activeRouteKeyRef.current === routeKeyAtStart) {
                            void fetchItems('liked', currentItemPage)
                        }
                    } else {
                        const err = await apiResponseJson(response).catch(() => null)
                        showError(extractApiErrorMessage(err?.detail, current.common.requestFailed))
                    }
                } catch (e) {
                    console.error('Failed to delete liked item', e)
                    showError(current.common.requestFailed)
                } finally {
                    deletingItemIdsRef.current.delete(lockKey)
                }
            }
            if (isCollectionPromptDismissed(REMOVE_LIKED_SKIN_DISMISSED_KEY)) {
                void removeLikedItem()
                return
            }
            const msg = current.collection.confirmRemoveLike
            setConfirmModal({
                isOpen: true,
                title: current.collection.confirmRemove,
                message: msg,
                dismissKey: REMOVE_LIKED_SKIN_DISMISSED_KEY,
                onConfirm: removeLikedItem,
            })
            return
        }

        if (targetCollectionId === 'creations_public' || targetCollectionId === 'creations_private') {
            const permanentlyDeleteSkin = async () => {
                if (deletingItemIdsRef.current.has(lockKey)) return
                deletingItemIdsRef.current.add(lockKey)
                try {
                    const response = await apiFetch(`/api/logs/${encodeURIComponent(lockKey)}`, {
                        method: 'DELETE',
                        skipGlobalError: true,
                    })
                    if (!response.ok) {
                        const err = await apiResponseJson(response).catch(() => null);
                        if (response.status === 403) {
                            const detailObj = err?.detail && typeof err.detail === 'object' ? err.detail as { code?: unknown } : null
                            if (detailObj?.code === 'account_deletion_pending') {
                                showError(extractApiErrorMessage(err?.detail, current.common.requestFailed))
                                return
                            }
                            setConfirmModal({
                                isOpen: true,
                                title: current.collection.deleteQuotaExceededTitle,
                                message: current.collection.deleteQuotaExceeded,
                                onConfirm: () => {
                                    navigate('/pro');
                                }
                            });
                            return;
                        }
                        const detailText = typeof err?.detail === 'string' ? err.detail : '';
                        const isCdnPending = detailText.includes('CDN withdrawal is pending') || detailText.toLowerCase().includes('cdn');
                        if (isCdnPending) {
                            window.dispatchEvent(new Event('user-updated'));
                            if (activeRouteKeyRef.current === routeKeyAtStart) {
                                void fetchItems(targetCollectionId, currentItemPage);
                            }
                            return;
                        }
                        showError(extractApiErrorMessage(err?.detail ?? err?.error, current.common.requestFailed));
                        return;
                    }
                    window.dispatchEvent(new Event('user-updated'));
                    if (activeRouteKeyRef.current === routeKeyAtStart) {
                        void fetchItems(targetCollectionId, currentItemPage);
                    }
                } catch (e) {
                    console.error('Failed to delete creation', e)
                    showError(current.common.requestFailed)
                } finally {
                    deletingItemIdsRef.current.delete(lockKey)
                }
            }
            if (isCollectionPromptDismissed(DELETE_SKIN_PERMANENT_DISMISSED_KEY)) {
                void permanentlyDeleteSkin()
                return
            }
            const warnMsg = current.collection.confirmPermanentDelete + 
                (!isPro ? current.collection.freeDeleteWarning : '');
            
            setConfirmModal({
                isOpen: true,
                title: current.collection.confirmDeleteTitle,
                message: warnMsg,
                dismissKey: DELETE_SKIN_PERMANENT_DISMISSED_KEY,
                onConfirm: permanentlyDeleteSkin,
            })
            return
        }

        // Normal Collection Item deletion
        const removeShortcutItem = async () => {
            if (deletingItemIdsRef.current.has(lockKey)) return
            deletingItemIdsRef.current.add(lockKey)
            try {
                const response = await apiFetch(`/api/collections/items/${encodeURIComponent(lockKey)}`, {
                    method: 'DELETE',
                    skipGlobalError: true,
                })
                if (response.ok) {
                    if (targetCollectionId != null && activeRouteKeyRef.current === routeKeyAtStart) {
                        void fetchItems(targetCollectionId, currentItemPage)
                    }
                } else {
                    const err = await apiResponseJson(response).catch(() => null)
                    showError(extractApiErrorMessage(err?.detail, current.common.requestFailed))
                }
            } catch (e) {
                console.error('Failed to delete item', e)
                showError(current.common.requestFailed)
            } finally {
                deletingItemIdsRef.current.delete(lockKey)
            }
        }
        if (isCollectionPromptDismissed(REMOVE_SKIN_SHORTCUT_DISMISSED_KEY)) {
            void removeShortcutItem()
            return
        }
        const msg = current.collection.confirmRemoveShortcut
        setConfirmModal({
            isOpen: true,
            title: current.collection.confirmRemove,
            message: msg,
            dismissKey: REMOVE_SKIN_SHORTCUT_DISMISSED_KEY,
            onConfirm: removeShortcutItem,
        })
    }

    const clearFilters = () => {
        setFilterName('')
        setFilterMode('')
        setSearchInput('')
        setModeInput('')
        setItemPage(1)
    }

    const enterCollection = (col: Collection) => {
        const uid = userId || myUserId;
        if (uid) {
            clearFilters()
            navigate(`/skin/collection/${uid}/${col.id}`);
        }
    }

    const [showShareToast, setShowShareToast] = useState(false)
    const shareToastTimerRef = useRef<number | ReturnType<typeof setTimeout> | null>(null)
    useEffect(() => {
        return () => {
            if (shareToastTimerRef.current) window.clearTimeout(shareToastTimerRef.current)
        }
    }, [])

    const handleShare = async (shareUrl: string, shareTitle: string) => {
        if (typeof navigator !== 'undefined' && navigator.share) {
            try {
                await navigator.share({
                    title: shareTitle,
                    url: shareUrl,
                })
                return
            } catch (err) {
                if ((err as Error)?.name === 'AbortError') return
            }
        }
        let copied = false
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            try {
                await navigator.clipboard.writeText(shareUrl)
                copied = true
            } catch (err) {
                console.error('Failed to copy share link via clipboard API', err)
            }
        }
        if (!copied && typeof document !== 'undefined') {
            try {
                const textArea = document.createElement('textarea')
                textArea.value = shareUrl
                textArea.style.position = 'fixed'
                textArea.style.opacity = '0'
                document.body.appendChild(textArea)
                textArea.select()
                document.execCommand('copy')
                document.body.removeChild(textArea)
                copied = true
            } catch {
                // ignore
            }
        }
        if (copied) {
            setShowShareToast(true)
            if (shareToastTimerRef.current) window.clearTimeout(shareToastTimerRef.current)
            shareToastTimerRef.current = window.setTimeout(() => setShowShareToast(false), 2000)
        }
    }

    const handleShareHome = () => {
        const targetUserId = userId || myUserId
        const shareUrl = targetUserId
            ? `${window.location.origin}/skin/collection/${targetUserId}`
            : `${window.location.origin}/skin/collection`
        void handleShare(shareUrl, pageTitle)
    }

    const handleShareCurrentCollection = () => {
        if (!currentCollection) return
        const targetUserId = userId || (currentCollection.user_id ? String(currentCollection.user_id) : myUserId)
        const shareUrl = targetUserId
            ? `${window.location.origin}/skin/collection/${targetUserId}/${currentCollection.id}`
            : `${window.location.origin}/skin/collection?id=${currentCollection.id}`
        const currentColName = currentCollection.id === 'creations_public' ? publicCreationsName : currentCollection.name
        const shareTitle = `${currentColName} | ${pageTitle}`
        void handleShare(shareUrl, shareTitle)
    }

    const workspaceRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const scroller = workspaceRef.current?.parentElement
        if (scroller) scroller.scrollTop = 0
    }, [currentCollection?.id, itemPage])

    if (!authSession) {
        return (
            <PageContainer outerClassName="max-h-dvh" className="relative overscroll-y-contain">
                <SEO title={current.nav.collection} description={current.collection.loginPrompt} />
                <div className="flex grow shrink-0 flex-col items-center justify-center gap-6 py-8 px-4 text-center">
                    <div
                        data-guest-auth-prompt="collection"
                        className="flex w-full max-w-md flex-col items-center gap-4 border border-white/15 bg-black/45 px-6 py-7 shadow-xl"
                    >
                        <div className="grid size-14 place-items-center border border-white/15 bg-white/5">
                            <Icon icon="pixelarticons:lock" aria-hidden="true" className="text-3xl text-[#a6df7a]" />
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <h1 className={`m-0 text-xl font-bold text-white ${current.fontClass}`}>
                                {current.common.authRequired}
                            </h1>
                            <p className={`m-0 text-xs leading-relaxed text-white/65 ${current.fontClass}`}>
                                {current.collection.loginPrompt}
                            </p>
                        </div>
                        <div className="flex w-full flex-col items-center gap-2 pt-1">
                            <GenerationSignIn current={current} />
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-3">
                        <Link
                            to="/skin/"
                            className={`flex min-h-11 items-center gap-2 border border-white/15 bg-white/5 px-4 py-2 text-xs text-white/85 no-underline transition-all hover:border-[#3c8527]/70 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a6df7a] ${current.fontClass}`}
                        >
                            <Icon icon="pixelarticons:image-new" aria-hidden="true" className="text-sm text-[#a6df7a]" />
                            <span>{current.generate.discoverPublicSkins}</span>
                            <Icon icon="pixelarticons:chevron-right" aria-hidden="true" className="text-xs opacity-70" />
                        </Link>
                    </div>
                </div>
                <div className="shrink-0">
                    <Footer current={current} />
                </div>
            </PageContainer>
        )
    }

    const showingFolder = Boolean(pathCollectionId || sharedId)
    const loadFailed = showingFolder
        ? loadStatus.items === 'failed' || (loadStatus.items === 'loaded' && !currentCollection)
        : loadStatus.public === 'failed' || (isOwnCollectionPage && loadStatus.private === 'failed')
    const emptyLibrary = !showingFolder && loadStatus.public === 'loaded' &&
        (!isOwnCollectionPage || loadStatus.private === 'loaded') &&
        !publicCollections.length && !privateCollections.length && originalCollections.every(col => col.item_count === 0)
    const emptyFolder = currentCollection && loadStatus.items === 'loaded' && items.length === 0
    const noMatches = emptyFolder && Boolean(filterName || filterMode)
    const showStartHint = emptyLibrary && isOwnCollectionPage
    const collectionName = currentCollection?.id === 'creations_public' ? publicCreationsName : currentCollection?.name
    const collectionTitle = currentCollection
        ? `${collectionName} | ${pageTitle}`
        : pageTitle;

    return (
        <PageContainer outerClassName="max-h-dvh" className="relative overscroll-y-contain">
            <SEO title={collectionTitle} description={pageSubtitle} />

            <div ref={workspaceRef} className="flex min-h-full shrink-0 flex-col gap-6">
                {/* Header */}
                <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4 border-b border-white/10 pb-6 shrink-0 w-full">
                    <div className="flex items-center gap-3 sm:gap-4 w-full min-w-0 md:flex-1">
                        {isOtherCollectionPage && (
                            <SkinAvatarImage
                                textureUrl={collectionOwner?.skin_url}
                                fallbackSrc={collectionOwner?.picture}
                                alt={ownerName}
                                className="w-12 h-12 sm:w-16 sm:h-16 border border-white/10"
                                framed={false}
                            />
                        )}
                        <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 mb-1 w-full">
                                {currentCollection && (
                                    <button
                                        onClick={() => {
                                            const uid = (userId || myUserId)!;
                                            clearFilters()
                                            navigate(`/skin/collection/${uid}`);
                                        }}
                                        aria-label={pageTitle}
                                        className="grid size-11 place-items-center hover:bg-white/10 text-white/70 hover:text-white transition-colors cursor-pointer shrink-0"
                                    >
                                        <Icon icon="pixelarticons:arrow-left" className="text-xl" />
                                    </button>
                                )}
                                <h2 className={`text-white text-xl sm:text-3xl m-0 min-w-0 line-clamp-2 [overflow-wrap:anywhere] ${current.fontClass}`}>
                                    {currentCollection ? collectionName : pageTitle}
                                </h2>
                                {(!showingFolder || currentCollection?.is_public) && (
                                    <button
                                        type="button"
                                        onClick={showingFolder ? handleShareCurrentCollection : handleShareHome}
                                        className={`ml-auto md:ml-0 flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 border border-white/10 bg-white/5 hover:bg-white/10 px-2.5 py-1 text-xs text-white transition-all active:translate-y-0.5 shrink-0 ${current.fontClass}`}
                                        title={current.collection.share}
                                        aria-label={current.collection.share}
                                    >
                                        <Icon icon="pixelarticons:forward" className="text-sm" />
                                        <span className="sr-only sm:not-sr-only">{current.collection.share}</span>
                                    </button>
                                )}
                            </div>
                            <p className={`text-white/60 text-sm ${current.fontClass}`}>
                                {currentCollection
                                    ? `${totalItems}`
                                    : pageSubtitle
                                }
                            </p>
                            {isOtherCollectionPage && (
                                <p className={`mt-1 text-white/50 text-xs break-all ${current.fontClass}`}>
                                    {currentCollection && <span>{ownerName} · </span>}
                                    <span>{current.collection.userId}: {userId}</span>
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="flex flex-col items-stretch md:items-end gap-3 w-full md:w-auto">
                        {!showingFolder && isOwnCollectionPage && (
                            <div className="flex w-full items-stretch gap-2 md:w-auto">
                                <button
                                    onClick={() => setIsCreateModalOpen(true)}
                                    className={`flex flex-1 min-w-0 min-h-11 cursor-pointer items-center justify-center gap-1.5 border-2 border-black bg-[#3c8527] px-2 sm:px-4 py-2 text-xs [overflow-wrap:anywhere] text-white transition-all hover:bg-[#4ea632] active:translate-y-0.5 md:flex-none ${current.fontClass}`}
                                >
                                    <Icon icon="pixelarticons:plus" />
                                    {current.collection.btnNew}
                                </button>

                                <div className={`relative flex-1 min-w-0 md:flex-none ${isUploadPickerOpen ? 'z-[60]' : ''}`}>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (isUploadPickerOpen) {
                                                setIsUploadPickerOpen(false)
                                                return
                                            }
                                            setUploadPickerTab('public')
                                            setUploadPickerPage(1)
                                            setSelectedUploadCollection(null)
                                            setIsUploadPickerOpen(true)
                                        }}
                                        aria-expanded={isUploadPickerOpen}
                                        className={`flex w-full h-full min-h-11 cursor-pointer items-center justify-center gap-1.5 border-2 border-black bg-[#3c8527] px-2 sm:px-4 py-2 text-xs [overflow-wrap:anywhere] text-white transition-all hover:bg-[#4ea632] active:translate-y-0.5 ${current.fontClass}`}
                                    >
                                        <Icon icon="pixelarticons:upload" />
                                        {current.collection.upload}
                                    </button>

                                    <input
                                        ref={homeUploadInputRef}
                                        type="file"
                                        accept="image/png,.png"
                                        className="hidden"
                                        onChange={handleHomeUploadItem}
                                    />

                                    {isUploadPickerOpen && (
                                        <button
                                            type="button"
                                            aria-label={current.modal.cancel}
                                            onClick={() => setIsUploadPickerOpen(false)}
                                            className="fixed inset-0 z-40 cursor-default"
                                        />
                                    )}

                                    <AnimatePresence>
                                        {isUploadPickerOpen && (
                                            <CollectionUploadPicker
                                                current={current}
                                                collections={uploadPickerCollections}
                                                activeTab={uploadPickerTab}
                                                selectedCollectionId={selectedUploadCollection?.id ?? null}
                                                page={uploadPickerPage}
                                                totalPages={uploadPickerTotalPages}
                                                isLoading={isLoadingUploadPicker}
                                                isPrivateUploadDisabled={!isPro}
                                                onTabChange={(tab) => {
                                                    setUploadPickerTab(tab)
                                                    setUploadPickerPage(1)
                                                    setSelectedUploadCollection(null)
                                                }}
                                                onSelectCollection={(collection) => setSelectedUploadCollection(selected =>
                                                    String(selected?.id) === String(collection.id) ? null : collection
                                                )}
                                                onPageChange={(page) => {
                                                    setUploadPickerPage(page)
                                                    setSelectedUploadCollection(null)
                                                }}
                                                onChooseImage={() => homeUploadInputRef.current?.click()}
                                                onClose={() => setIsUploadPickerOpen(false)}
                                            />
                                        )}
                                    </AnimatePresence>
                                </div>
                            </div>
                        )}

                        {currentCollection && (
                            <div className="flex flex-col items-stretch md:items-end gap-3 w-full md:w-auto">
                                {/* Header Filter Bar */}
                                <form role="search" className="grid grid-cols-[minmax(0,1fr)_auto] sm:flex items-stretch gap-2 w-full sm:w-auto"
                                    onSubmit={event => {
                                        event.preventDefault()
                                        setFilterName(searchInput.trim())
                                        setFilterMode(modeInput)
                                        setItemPage(1)
                                    }}>
                                    <div className="relative col-span-2 w-full sm:w-64">
                                        <Icon icon="pixelarticons:search" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-white/40 text-xs" />
                                        <input
                                            type="text"
                                            value={searchInput}
                                            onChange={(e) => setSearchInput(e.target.value)}
                                            aria-label={current.collection.filterName}
                                            placeholder={current.collection.filterName}
                                            className="w-full min-h-11 bg-black/40 border border-white/10 pl-8 pr-4 py-2 text-white text-base sm:text-xs outline-none focus:border-[#3c8527] transition-colors font-pixel-hans"
                                        />
                                    </div>
                                    <select
                                        aria-label={current.collection.filterType}
                                        value={modeInput}
                                        onChange={(e) => setModeInput(e.target.value)}
                                        className="min-h-11 bg-black/40 border border-white/10 px-3 py-2 text-white text-base sm:text-xs outline-none focus:border-[#3c8527] transition-colors cursor-pointer font-pixel-hans w-full sm:w-auto min-w-0 sm:min-w-[120px]"
                                    >
                                        <option value="">{current.collection.allTypes}</option>
                                        <option value="aigc_text_to_skin">{current.collection.modeTextToSkin}</option>
                                        <option value="aigc_image_to_skin">{current.collection.modeImageToSkin}</option>
                                        <option value="aigc_image_edit_to_skin">{current.collection.modeImageEditToSkin}</option>
                                        <option value="human_edit">{current.collection.modeHumanEdit}</option>
                                        <option value="human_upload">{current.collection.modeHumanUpload}</option>
                                    </select>
                                    <button
                                        type="submit"
                                        className={`px-4 py-2 bg-[#3c8527] hover:bg-[#4ea632] text-white text-xs border border-black cursor-pointer transition-all active:translate-y-0.5 w-full sm:w-auto ${current.fontClass}`}
                                    >
                                        {current.collection.search}
                                    </button>
                                </form>
                            </div>
                        )}
                    </div>
                </div>

                {/* Content Grid */}
                <div className="flex-1 flex flex-col gap-8">
                    {!isLoading && !isLoadingCollection && (loadFailed || emptyLibrary || emptyFolder) && (
                        <div className={`flex flex-col gap-3 border border-white/15 bg-black/30 p-4 sm:p-5 ${current.fontClass}`}>
                            <div className="flex items-center gap-3">
                                {showStartHint ? (
                                    <img src="/images/skin_example_cosmic.webp" alt="" width="64" height="64"
                                        className="size-16 shrink-0 object-cover object-right" />
                                ) : (
                                    <Icon aria-hidden="true" className="shrink-0 text-2xl text-white/60"
                                        icon={loadFailed ? 'pixelarticons:alert' : noMatches ? 'pixelarticons:search' : 'pixelarticons:folder'} />
                                )}
                                <p role="status" className="m-0 text-sm leading-relaxed text-white/85">
                                    {loadFailed ? current.common.requestFailed : noMatches ? current.discovery.noResults
                                        : showStartHint ? current.collection.startHint : current.collection.empty}
                                </p>
                            </div>
                            {loadFailed || noMatches ? (
                                <button type="button" onClick={loadFailed ? () => setRetryCount(count => count + 1) : clearFilters}
                                    className="min-h-11 self-start cursor-pointer border border-white/20 bg-white/5 px-4 text-xs text-white hover:bg-white/10">
                                    {loadFailed ? current.collection.retry : current.collection.clearFilters}
                                </button>
                            ) : (
                                <div className="flex flex-wrap gap-2">
                                    <Link to="/skin/?view=list"
                                        className="flex min-h-11 flex-1 items-center justify-center gap-2 bg-[#326f21] px-2 text-center text-xs text-white hover:bg-[#3c8527] sm:flex-none sm:px-4">
                                        <Icon icon="pixelarticons:search" aria-hidden="true" />
                                        {current.edit.discoverSkins}
                                    </Link>
                                    {showStartHint && (
                                        <Link to="/skin/generate"
                                            className="flex min-h-11 flex-1 items-center justify-center gap-2 border border-white/20 bg-white/5 px-2 text-center text-xs text-white hover:bg-white/10 sm:flex-none sm:px-4">
                                            <Icon icon="pixelarticons:zap" aria-hidden="true" />
                                            {current.collection.btnGenerate}
                                        </Link>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                    {/* Collection List View */}
                    {!showingFolder && (
                        <>
                            {/* Default Collections Section */}
                            {originalCollections.length > 0 && (
                                <div className="flex flex-col gap-4">
                                    <div className="flex items-center gap-4">
                                        <span className={`text-white/60 text-[10px] uppercase tracking-widest font-bold ${current.fontClass}`}>
                                            {current.collection.labelDefault}
                                        </span>
                                        <div className="h-px flex-1 bg-white/5" />
                                    </div>
                                    <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-6">
                                        {originalCollections.filter(col => isOwnCollectionPage || col.is_public).map((col) => {
                                            const isLiked = col.id === 'liked';
                                            const isPubCreations = col.id === 'creations_public';
                                            const isPrivCreations = col.id === 'creations_private';

                                            const localizedName = isLiked ? current.collection.myLikes
                                                : isPubCreations ? publicCreationsName
                                                    : isPrivCreations ? current.collection.creationsPrivate
                                                        : col.name;

                                            let icon = "pixelarticons:folder";
                                            let hoverBorder = "group-hover:border-green-500/30";
                                            let hoverBg = "group-hover:bg-green-500/5";
                                            let iconHoverColor = "group-hover:text-[#3c8527]";
                                            let countIcon = col.is_public ? "pixelarticons:bullseye" : "pixelarticons:lock";
                                            let countIconColor = "";

                                            if (isLiked) {
                                                icon = "pixelarticons:heart";
                                                hoverBorder = "group-hover:border-red-500/30";
                                                hoverBg = "group-hover:bg-red-500/5";
                                                iconHoverColor = "group-hover:text-red-500";
                                                countIcon = "pixelarticons:heart";
                                                countIconColor = "text-red-500";
                                            } else if (isPubCreations) {
                                                icon = "pixelarticons:image";
                                                hoverBorder = "group-hover:border-blue-500/30";
                                                hoverBg = "group-hover:bg-blue-500/5";
                                                iconHoverColor = "group-hover:text-blue-500";
                                                countIcon = "pixelarticons:bullseye";
                                                countIconColor = "text-blue-500";
                                            } else if (isPrivCreations) {
                                                icon = "pixelarticons:image-plus";
                                                hoverBorder = "group-hover:border-purple-500/30";
                                                hoverBg = "group-hover:bg-purple-500/5";
                                                iconHoverColor = "group-hover:text-purple-500";
                                                countIcon = "pixelarticons:lock";
                                                countIconColor = "text-purple-500";
                                            }

                                            return (
                                                <button
                                                    type="button"
                                                    key={col.id}
                                                    onClick={() => enterCollection({ ...col, name: localizedName })}
                                                    className="group flex min-w-0 flex-col gap-3 cursor-pointer text-left animate-in fade-in zoom-in duration-300"
                                                >
                                                    <span className={`w-full aspect-square bg-white/5 border border-white/10 group-hover:bg-white/10 ${hoverBorder} transition-all flex items-center justify-center relative overflow-hidden`}>
                                                        <span className="flex flex-col items-center justify-center w-full h-full">
                                                            <span className="relative w-full h-full flex items-center justify-center">
                                                                {/* Background Icon */}
                                                                <Icon icon={icon} className={`text-4xl sm:text-6xl lg:text-7xl ${col.item_count ? 'text-white/5' : 'text-white/35'} ${iconHoverColor} transition-colors z-0 absolute`} />

                                                                {/* Preview Stack */}
                                                                {renderPreviewStack(col.previews)}
                                                            </span>
                                                        </span>

                                                        {/* Item Count - Top Right of Card */}
                                                        <span className="absolute top-2 right-2 px-1.5 py-0.5 bg-black/60 text-[10px] text-white/90 border border-white/10 rounded-sm flex items-center gap-1 z-20 backdrop-blur-sm">
                                                            <Icon icon={countIcon} className={countIconColor} />
                                                            {col.item_count}
                                                        </span>

                                                        <span className={`absolute inset-0 ${hoverBg} transition-colors pointer-events-none`} />
                                                    </span>
                                                    <span className="flex flex-col gap-0.5 sm:px-1 pb-2">
                                                        <span className={`text-white/85 text-balance text-[11px] sm:text-xs [overflow-wrap:anywhere] ${current.fontClass}`}>{localizedName}</span>
                                                        <span className={`hidden sm:inline text-white/50 text-[9px] uppercase ${current.fontClass}`}>
                                                            {current.collection.typeCollection}
                                                        </span>
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* Custom Collections - Public */}
                            {publicCollections.length > 0 && (
                                <div className="flex flex-col gap-4">
                                    <div className="flex items-center gap-4">
                                        <div className="flex items-center gap-2">
                                            <span className={`text-white/20 text-[10px] uppercase tracking-widest font-bold ${current.fontClass}`}>
                                                {current.collection.labelPublic}
                                            </span>
                                            {publicColTotalPages > 1 && (
                                                <div className="flex items-center gap-2 ml-2">
                                                    <button
                                                        disabled={isLoading || publicColPage === 1}
                                                        onClick={(e) => { e.stopPropagation(); setPublicColPage(p => Math.max(1, p - 1)); }}
                                                        className="p-1 bg-white/5 hover:bg-white/10 disabled:opacity-20 text-white border border-white/10 cursor-pointer"
                                                    >
                                                        <Icon icon="pixelarticons:chevron-left" className="text-[10px]" />
                                                    </button>
                                                    <span className="text-white/40 text-[9px] min-w-[24px] text-center">{publicColPage} / {publicColTotalPages}</span>
                                                    <button
                                                        disabled={isLoading || publicColPage === publicColTotalPages}
                                                        onClick={(e) => { e.stopPropagation(); setPublicColPage(p => Math.min(publicColTotalPages, p + 1)); }}
                                                        className="p-1 bg-white/5 hover:bg-white/10 disabled:opacity-20 text-white border border-white/10 cursor-pointer"
                                                    >
                                                        <Icon icon="pixelarticons:chevron-right" className="text-[10px]" />
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                        <div className="h-px flex-1 bg-white/5" />
                                    </div>
                                    <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-6">
                                        {publicCollections.map((col) => (
                                            <div
                                                key={col.id}
                                                onClick={() => enterCollection(col)}
                                                className="group flex flex-col gap-3 cursor-pointer animate-in fade-in zoom-in duration-300"
                                            >
                                                <div className="aspect-square bg-white/5 border border-white/10 group-hover:bg-white/10 group-hover:border-green-500/30 transition-all flex items-center justify-center relative overflow-hidden">
                                                    <div className="flex flex-col items-center justify-center w-full h-full">
                                                        <div className="relative w-full h-full flex items-center justify-center">
                                                            {/* Background Icon */}
                                                            <Icon icon="pixelarticons:folder" className="text-6xl lg:text-7xl text-white/5 group-hover:text-[#3c8527] transition-colors z-0 absolute" />

                                                            {/* Preview Stack */}
                                                            {renderPreviewStack(col.previews)}
                                                        </div>
                                                    </div>

                                                    {/* Item Count - Top Right of Card */}
                                                    <span className="absolute top-2 right-2 px-1.5 py-0.5 bg-black/60 text-[10px] text-white/90 border border-white/10 rounded-sm flex items-center gap-1 z-20 backdrop-blur-sm">
                                                        <Icon icon={col.is_public ? "pixelarticons:bullseye" : "pixelarticons:lock"} />
                                                        {col.item_count}
                                                    </span>

                                                    {isOwnCollectionPage && String(col.user_id) === myUserId && (
                                                        <div className="absolute top-2 left-2 flex gap-1 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity z-20">
                                                            <button
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setCollectionToRename(col);
                                                                    setRenameCollectionName(col.name);
                                                                    setIsRenameModalOpen(true);
                                                                }}
                                                                className="p-1 bg-blue-900/40 hover:bg-blue-600 text-white/60 hover:text-white border border-white/10"
                                                                title={current.collection.btnRename}
                                                            >
                                                                <Icon icon="pixelarticons:edit" className="text-xs" />
                                                            </button>
                                                            <button
                                                                onClick={(e) => handleDeleteCollection(e, col.id)}
                                                                className="p-1 bg-red-900/40 hover:bg-red-600 text-white/60 hover:text-white border border-white/10"
                                                                title={current.collection.btnDelete}
                                                            >
                                                                <Icon icon="pixelarticons:trash" className="text-xs" />
                                                            </button>
                                                        </div>
                                                    )}

                                                    <div className="absolute inset-0 bg-green-500/0 group-hover:bg-green-500/5 transition-colors pointer-events-none" />
                                                </div>
                                                <div className="flex flex-col gap-0.5 px-1 pb-2">
                                                    <span className={`text-white/80 text-[11px] sm:text-xs truncate ${current.fontClass}`}>{col.name}</span>
                                                    <span className={`text-white/20 text-[9px] uppercase ${current.fontClass}`}>
                                                        {current.collection.typeCollection}
                                                    </span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Custom Collections - Private */}
                            {isOwnCollectionPage && privateCollections.length > 0 && (
                                <div className="flex flex-col gap-4">
                                    <div className="flex items-center gap-4">
                                        <div className="flex items-center gap-2">
                                            <span className={`text-white/20 text-[10px] uppercase tracking-widest font-bold ${current.fontClass}`}>
                                                {current.collection.labelPrivate}
                                            </span>
                                            {privateColTotalPages > 1 && (
                                                <div className="flex items-center gap-2 ml-2">
                                                    <button
                                                        disabled={isLoading || privateColPage === 1}
                                                        onClick={(e) => { e.stopPropagation(); setPrivateColPage(p => Math.max(1, p - 1)); }}
                                                        className="p-1 bg-white/5 hover:bg-white/10 disabled:opacity-20 text-white border border-white/10 cursor-pointer"
                                                    >
                                                        <Icon icon="pixelarticons:chevron-left" className="text-[10px]" />
                                                    </button>
                                                    <span className="text-white/40 text-[9px] min-w-[24px] text-center">{privateColPage} / {privateColTotalPages}</span>
                                                    <button
                                                        disabled={isLoading || privateColPage === privateColTotalPages}
                                                        onClick={(e) => { e.stopPropagation(); setPrivateColPage(p => Math.min(privateColTotalPages, p + 1)); }}
                                                        className="p-1 bg-white/5 hover:bg-white/10 disabled:opacity-20 text-white border border-white/10 cursor-pointer"
                                                    >
                                                        <Icon icon="pixelarticons:chevron-right" className="text-[10px]" />
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                        <div className="h-px flex-1 bg-white/5" />
                                    </div>
                                    <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-6">
                                        {privateCollections.map((col) => (
                                            <div
                                                key={col.id}
                                                onClick={() => enterCollection(col)}
                                                className="group flex flex-col gap-3 cursor-pointer animate-in fade-in zoom-in duration-300"
                                            >
                                                <div className="aspect-square bg-white/5 border border-white/10 group-hover:bg-white/10 group-hover:border-green-500/30 transition-all flex items-center justify-center relative overflow-hidden">
                                                    <div className="flex flex-col items-center justify-center w-full h-full">
                                                        <div className="relative w-full h-full flex items-center justify-center">
                                                            {/* Background Icon */}
                                                            <Icon icon="pixelarticons:folder" className="text-6xl lg:text-7xl text-white/5 group-hover:text-[#3c8527] transition-colors z-0 absolute" />

                                                            {/* Preview Stack */}
                                                            {renderPreviewStack(col.previews)}
                                                        </div>
                                                    </div>

                                                    {/* Item Count - Top Right of Card */}
                                                    <span className="absolute top-2 right-2 px-1.5 py-0.5 bg-black/60 text-[10px] text-white/90 border border-white/10 rounded-sm flex items-center gap-1 z-20 backdrop-blur-sm">
                                                        <Icon icon={col.is_public ? "pixelarticons:bullseye" : "pixelarticons:lock"} />
                                                        {col.item_count}
                                                    </span>

                                                    {isOwnCollectionPage && String(col.user_id) === myUserId && (
                                                        <div className="absolute top-2 left-2 flex gap-1 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity z-20">
                                                            <button
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setCollectionToRename(col);
                                                                    setRenameCollectionName(col.name);
                                                                    setIsRenameModalOpen(true);
                                                                }}
                                                                className="p-1 bg-blue-900/40 hover:bg-blue-600 text-white/60 hover:text-white border border-white/10"
                                                                title={current.collection.btnRename}
                                                            >
                                                                <Icon icon="pixelarticons:edit" className="text-xs" />
                                                            </button>
                                                            <button
                                                                onClick={(e) => handleDeleteCollection(e, col.id)}
                                                                className="p-1 bg-red-900/40 hover:bg-red-600 text-white/60 hover:text-white border border-white/10"
                                                                title={current.collection.btnDelete}
                                                            >
                                                                <Icon icon="pixelarticons:trash" className="text-xs" />
                                                            </button>
                                                        </div>
                                                    )}

                                                    <div className="absolute inset-0 bg-green-500/0 group-hover:bg-green-500/5 transition-colors pointer-events-none" />
                                                </div>
                                                <div className="flex flex-col gap-0.5 px-1 pb-2">
                                                    <span className={`text-white/80 text-[11px] sm:text-xs truncate ${current.fontClass}`}>{col.name}</span>
                                                    <span className={`text-white/20 text-[9px] uppercase ${current.fontClass}`}>
                                                        {current.collection.typeCollection}
                                                    </span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </>
                    )}

                    {/* Items inside Collection View */}
                    {currentCollection && items.length > 0 && (
                        <div className="flex flex-col gap-6">
                            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-6">
                                {items.map((item) => (
                                    <div
                                        key={item.id}
                                        className="group flex flex-col gap-3 cursor-pointer animate-in fade-in zoom-in duration-300"
                                    >
                                        <div className="aspect-square bg-white/5 border border-white/10 group-hover:bg-white/10 group-hover:border-green-500/30 transition-all flex items-center justify-center relative overflow-hidden">
                                            <div onClick={() => setSelectedItem(item)} className="w-[80%] h-[80%] flex items-center justify-center cursor-pointer group-hover:scale-110 transition-transform">
                                                <Skin2DImg
                                                    src={item.data.result || item.data.url || item.data.result_render_2d || item.data.preview || ''}
                                                    className="w-full h-full object-contain drop-shadow-lg"
                                                />
                                            </div>
                                            {canManageCurrentCollection && (
                                                <button
                                                    onClick={(e) => handleDeleteItem(e, item.id)}
                                                    title={current.collection.btnDelete}
                                                    className="absolute top-2 left-2 p-1 bg-red-900/40 hover:bg-red-600 text-white/60 hover:text-white border border-white/10 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
                                                >
                                                    <Icon icon="pixelarticons:close" className="text-xs" />
                                                </button>
                                            )}
                                            {canUploadToCurrentCollection && currentCollection && !currentCollection.original_creation && typeof item.data.is_public === 'boolean' && (
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); moveCollections.reload(); setItemToMove(item); setIsMoveModalOpen(true); }}
                                                    className="absolute top-2 right-2 p-1 bg-green-900/40 hover:bg-green-600 text-white/60 hover:text-white border border-white/10 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
                                                    title={current.collection.moveToCollection}
                                                >
                                                    <Icon icon="pixelarticons:folder-minus" className="text-xs" />
                                                </button>
                                            )}
                                            <div className="absolute inset-0 bg-green-500/0 group-hover:bg-green-500/5 transition-colors pointer-events-none" />
                                            {typeof item.data.is_public === 'boolean' && (
                                                <span className={`absolute bottom-2 right-2 z-10 flex items-center gap-1 border bg-black/75 px-1.5 py-0.5 text-[9px] uppercase pointer-events-none ${current.fontClass} ${item.data.is_public
                                                    ? 'border-blue-400/30 text-blue-300'
                                                    : 'border-orange-400/30 text-orange-300'}`}>
                                                    <Icon icon={item.data.is_public ? 'pixelarticons:earth' : 'pixelarticons:lock'} className="text-[10px]" />
                                                    {item.data.is_public ? current.collection.public : current.collection.private}
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex flex-col gap-0.5 px-1 pb-2">
                                            <span className={`text-white/80 text-[11px] sm:text-xs truncate ${current.fontClass}`}>{item.name}</span>
                                            <span className={`text-white/20 text-[9px] uppercase ${current.fontClass}`}>
                                                {(() => {
                                                    switch (item.type) {
                                                        case 'aigc_text_to_skin': return current.collection.modeTextToSkin;
                                                        case 'aigc_image_to_skin': return current.collection.modeImageToSkin;
                                                        case 'aigc_image_edit_to_skin': return current.collection.modeImageEditToSkin;
                                                        case 'human_edit': return current.collection.modeHumanEdit;
                                                        case 'human_upload': return current.collection.modeHumanUpload;
                                                        default: return item.type;
                                                    }
                                                })()}
                                            </span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* Footer (Pagination & Actions) */}
                {currentCollection && (
                    <div className="mt-auto pt-3 sm:pt-6 border-t border-white/5 flex flex-row flex-wrap items-center justify-between gap-2 sm:gap-4 shrink-0 w-full">
                        {/* Left: Pagination */}
                        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                            {currentCollection && itemTotalPages > 1 && (
                                <>
                                    <button
                                        aria-label={current.collection.previousPage}
                                        disabled={isLoading || itemPage === 1}
                                        onClick={() => setItemPage(p => Math.max(1, p - 1))}
                                        className="grid size-11 place-items-center bg-white/5 hover:bg-white/10 disabled:opacity-20 text-white border border-white/10 cursor-pointer transition-colors"
                                    >
                                        <Icon icon={isLoading ? "pixelarticons:reload" : "pixelarticons:chevron-left"} className={`text-xs sm:text-base ${isLoading ? "animate-spin" : ""}`} />
                                    </button>

                                    <div className={`text-white/40 text-[10px] sm:text-xs px-0.5 ${current.fontClass}`}>
                                        {`${itemPage}/${itemTotalPages}`}
                                    </div>

                                    <button
                                        aria-label={current.collection.nextPage}
                                        disabled={isLoading || itemPage === itemTotalPages}
                                        onClick={() => setItemPage(p => Math.min(itemTotalPages, p + 1))}
                                        className="grid size-11 place-items-center bg-white/5 hover:bg-white/10 disabled:opacity-20 text-white border border-white/10 cursor-pointer transition-colors"
                                    >
                                        <Icon icon={isLoading ? "pixelarticons:reload" : "pixelarticons:chevron-right"} className={`text-xs sm:text-base ${isLoading ? "animate-spin" : ""}`} />
                                    </button>
                                </>
                            )}
                        </div>

                        {/* Right: Actions (Upload & Generate) */}
                        <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 max-w-full ml-auto">
                            {currentCollection?.is_public && (
                                <button
                                    type="button"
                                    onClick={handleShareCurrentCollection}
                                    className={`px-2 py-1.5 sm:px-4 sm:py-2 bg-[#1a1a1a] hover:bg-white/10 text-white border border-white/10 sm:border-2 cursor-pointer min-h-11 text-xs hidden sm:flex items-center justify-center gap-1 sm:gap-2 transition-all active:translate-y-0.5 text-center ${current.fontClass}`}
                                    title={current.collection.share}
                                    aria-label={current.collection.share}
                                >
                                    <Icon icon="pixelarticons:forward" className="text-xs sm:text-sm" />
                                    <span>{current.collection.share}</span>
                                </button>
                            )}

                            {canManageCurrentCollection && (
                                <Link
                                    to="/skin/generate"
                                    className={`px-2 py-1.5 sm:px-4 sm:py-2 bg-[#1a1a1a] hover:bg-white/10 text-white border border-white/10 sm:border-2 cursor-pointer min-h-11 text-xs flex items-center justify-center gap-1 sm:gap-2 transition-all active:translate-y-0.5 text-center ${current.fontClass}`}
                                >
                                    <Icon icon="pixelarticons:zap" className="text-xs sm:text-sm" />
                                    <span>{current.collection.btnGenerate}</span>
                                </Link>
                            )}

                            {canUploadToCurrentCollection && (
                                <div className="flex flex-wrap items-center gap-2 sm:gap-3 max-w-full">
                                    <input
                                        id="upload-item-input"
                                        type="file"
                                        accept="image/png,.png"
                                        aria-describedby="collection-skin-upload-hint"
                                        style={{ display: 'none' }}
                                        onChange={handleUploadItem}
                                    />
                                    {(!isPro && !currentCollection.is_public) ? (
                                        <div className="flex flex-wrap items-center gap-2 sm:gap-3 max-w-full">
                                            <Link
                                                to="/pro"
                                                className="flex min-h-11 items-center justify-center gap-1 px-1.5 py-1 sm:px-2 sm:py-1 bg-yellow-400/10 border border-yellow-400/20 text-yellow-400 cursor-pointer hover:bg-yellow-400/20 transition-all animate-in fade-in slide-in-from-left-2 duration-300"
                                            >
                                                <Icon icon="pixelarticons:crown" className="text-[10px] sm:text-xs" />
                                                <span className={`text-[11px] font-bold ${current.fontClass}`}>
                                                    {current.generate.privateTip}
                                                </span>
                                            </Link>
                                            <button
                                                disabled
                                                className={`px-2 py-1.5 sm:px-4 sm:py-2 bg-gray-700 text-white/40 border border-black sm:border-2 cursor-not-allowed min-h-11 text-xs flex items-center justify-center gap-1 sm:gap-2 transition-all text-center ${current.fontClass}`}
                                            >
                                                <Icon icon="pixelarticons:upload" className="text-xs sm:text-sm" />
                                                <span>{current.collection.upload}</span>
                                            </button>
                                        </div>
                                    ) : (
                                        <button
                                            aria-describedby="collection-skin-upload-hint"
                                            onClick={() => {
                                                document.getElementById('upload-item-input')?.click();
                                            }}
                                            className={`px-2 py-1.5 sm:px-4 sm:py-2 bg-[#3c8527] hover:bg-[#4ea632] text-white border border-black sm:border-2 cursor-pointer min-h-11 text-xs flex items-center justify-center gap-1 sm:gap-2 transition-all active:translate-y-0.5 text-center ${current.fontClass}`}
                                        >
                                            <Icon icon="pixelarticons:upload" className="text-xs sm:text-sm" />
                                            <span>{current.collection.upload}</span>
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                        {canUploadToCurrentCollection && (
                            <p id="collection-skin-upload-hint" className={`w-full text-right text-[10px] leading-relaxed text-white/50 ${current.fontClass}`}>
                                {current.collection.uploadSkinHint}
                            </p>
                        )}
                    </div>
                )}
            </div>

                {/* Create Collection Modal */}
                {isCreateModalOpen && (
                    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
                        <div className="w-full max-w-sm bg-[#1a1a1a] border-2 border-white/10 p-6 flex flex-col gap-6 shadow-2xl">
                            <h3 className={`text-white text-xl m-0 ${current.fontClass}`}>
                                {current.collection.create}
                            </h3>

                            <div className="flex flex-col gap-4">
                                <div className="flex flex-col gap-1.5">
                                    <label className={`text-white/40 text-[10px] uppercase font-bold tracking-wider ${current.fontClass}`}>
                                        {current.collection.name}
                                    </label>
                                    <input
                                        type="text"
                                        value={newCollectionName}
                                        onChange={(e) => setNewCollectionName(e.target.value)}
                                        placeholder={current.collection.enterName}
                                        className="w-full bg-black/40 border border-white/10 p-3 text-white text-sm outline-none focus:border-[#3c8527] transition-colors"
                                        autoFocus
                                    />
                                </div>

                                <div className="flex flex-col gap-2">
                                    <label className={`text-white/40 text-[10px] uppercase font-bold tracking-wider ${current.fontClass}`}>
                                        {current.collection.visibility}
                                    </label>
                                    <div className="grid grid-cols-2 gap-2">
                                        <button
                                            onClick={() => setIsNewCollectionPublic(true)}
                                            className={`p-2 border flex items-center justify-center gap-2 text-xs transition-all cursor-pointer ${isNewCollectionPublic
                                                ? 'bg-[#3c8527]/20 border-[#3c8527] text-white'
                                                : 'bg-white/5 border-white/10 text-white/40 hover:bg-white/10'
                                                } ${current.fontClass}`}
                                        >
                                            <Icon icon="pixelarticons:bullseye" className="text-base" />
                                            {current.collection.public}
                                        </button>
                                        <button
                                            onClick={() => setIsNewCollectionPublic(false)}
                                            className={`p-2 border flex items-center justify-center gap-2 text-xs transition-all cursor-pointer ${!isNewCollectionPublic
                                                ? 'bg-red-900/20 border-red-500/50 text-white'
                                                : 'bg-white/5 border-white/10 text-white/40 hover:bg-white/10'
                                                } ${current.fontClass}`}
                                        >
                                            <Icon icon="pixelarticons:lock" className="text-base" />
                                            {current.collection.private}
                                        </button>
                                    </div>
                                </div>
                            </div>

                            <div className="flex gap-3 justify-end mt-2">
                                <button
                                    onClick={() => {
                                        setIsCreateModalOpen(false)
                                        setNewCollectionName('')
                                    }}
                                    className={`px-4 py-2 text-white/40 hover:text-white text-xs cursor-pointer transition-colors ${current.fontClass}`}
                                >
                                    {current.modal.cancel}
                                </button>
                                <button
                                    onClick={handleCreateCollection}
                                    disabled={!newCollectionName.trim() || isCreatingCollection}
                                    className={`px-6 py-2 bg-[#3c8527] hover:bg-[#4ea632] disabled:opacity-30 disabled:hover:bg-[#3c8527] text-white border-2 border-black cursor-pointer text-xs transition-all active:translate-y-0.5 ${current.fontClass}`}
                                >
                                    {current.collection.btnCreate}
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* Rename Collection Modal */}
                {isRenameModalOpen && collectionToRename && (
                    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
                        <div className="w-full max-w-sm bg-[#1a1a1a] border-2 border-white/10 p-6 flex flex-col gap-6 shadow-2xl">
                            <h3 className={`text-white text-xl m-0 ${current.fontClass}`}>
                                {current.collection.rename}
                            </h3>

                            <div className="flex flex-col gap-4">
                                <div className="flex flex-col gap-1.5">
                                    <label className={`text-white/40 text-[10px] uppercase font-bold tracking-wider ${current.fontClass}`}>
                                        {current.collection.name}
                                    </label>
                                    <input
                                        type="text"
                                        value={renameCollectionName}
                                        onChange={(e) => setRenameCollectionName(e.target.value)}
                                        placeholder={current.collection.enterNewName}
                                        className="w-full bg-black/40 border border-white/10 p-3 text-white text-sm outline-none focus:border-[#3c8527] transition-colors"
                                        autoFocus
                                    />
                                </div>
                            </div>

                            <div className="flex gap-3 justify-end mt-2">
                                <button
                                    onClick={() => {
                                        setIsRenameModalOpen(false)
                                        setCollectionToRename(null)
                                    }}
                                    className={`px-4 py-2 text-white/40 hover:text-white text-xs cursor-pointer transition-colors ${current.fontClass}`}
                                >
                                    {current.modal.cancel}
                                </button>
                                <button
                                    onClick={handleRenameCollection}
                                    disabled={!renameCollectionName.trim() || isRenamingCollection}
                                    className={`px-6 py-2 bg-[#3c8527] hover:bg-[#4ea632] disabled:opacity-30 disabled:hover:bg-[#3c8527] text-white border-2 border-black cursor-pointer text-xs transition-all active:translate-y-0.5 ${current.fontClass}`}
                                >
                                    {current.collection.btnRename}
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                <AnimatePresence>
                    {selectedItem && (
                        <MCModal
                            item={{
                                id: selectedItem.log_id || '',
                                prompt: selectedItem.name,
                                name: selectedItem.name,
                                mode: 'human_upload',
                                source: '',
                                creator: { id: '', username: '' },
                                timestamp: '',
                                likes_count: 0,
                                is_liked: false,
                                model_version: '',
                                is_pro: false,
                                result: selectedItem.data.result || selectedItem.data.url || '',
                                is_public: selectedItem.data.is_public === true
                            }}
                            current={current}
                            textureUrl={selectedItem.data.result || selectedItem.data.url || ''}
                            closeModal={() => {
                                setSelectedItem(null)
                                if (currentCollection) {
                                    void fetchItems(currentCollection.id, itemPage, sharedId ? undefined : userId)
                                }
                            }}
                            onEdit={(texUrl, logId, isPublic, name) => navigate('/skin/edit', { state: { textureUrl: texUrl, passedLogId: logId, isPublic, name } })}

                            onAiEdit={(source: string, id: string, isPublic: boolean) => navigate('/skin/generate', { state: { sourceImage: source, sourceId: id, mode: 'aigc_image_edit_to_skin', isPublic } })}
                        />
                    )}
                </AnimatePresence>

                {/* Move Item Modal */}
                {canMoveItem && (
                    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200 pointer-events-auto">
                        <div role="dialog" aria-modal="true" aria-label={current.collection.moveToCollection} className="w-full max-w-sm bg-[#1a1a1a] border-2 border-white/10 p-6 flex flex-col gap-6 shadow-2xl">
                            <h3 className={`text-white text-xl m-0 ${current.fontClass}`}>
                                {current.collection.moveToCollection}
                            </h3>

                            <div className="flex flex-col gap-2 max-h-60 overflow-y-auto custom-scrollbar">
                                {moveCollections.status === 'loading' && (
                                    <p role="status" className={`m-0 py-4 text-center text-xs text-white/40 ${current.fontClass}`}>{current.mcmodal.loading}</p>
                                )}
                                {moveCollections.status === 'error' && (
                                    <div className={`flex flex-col gap-2 text-xs ${current.fontClass}`}>
                                        <p role="alert" className="m-0 text-white/60">{current.collection.moveCollectionsLoadFailed}</p>
                                        <button type="button" onClick={moveCollections.reload} className="cursor-pointer self-center px-3 py-2 text-white/80 hover:text-white underline underline-offset-2">
                                            {current.collection.retry}
                                        </button>
                                    </div>
                                )}
                                {moveCollections.targets.map(col => (
                                    <button
                                        key={col.id}
                                        disabled={isMovingItem}
                                        onClick={() => handleMoveItem(col.id)}
                                        className="flex items-center gap-3 p-3 bg-white/5 hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed border border-white/10 text-white text-sm cursor-pointer transition-colors"
                                    >
                                        <Icon icon="pixelarticons:folder" className="text-lg text-white/40" />
                                        <span className="flex-1 text-left">{col.name}</span>
                                        <Icon icon={col.is_public ? "pixelarticons:bullseye" : "pixelarticons:lock"} className="text-white/20" />
                                    </button>
                                ))}
                                {moveCollections.status === 'ready' && moveCollections.targets.length === 0 && (
                                    <div className="text-white/40 text-xs text-center py-4">
                                        {current.collection.noCollectionAvailable}
                                    </div>
                                )}
                            </div>

                            <div className="flex gap-3 justify-end mt-2">
                                <button
                                    onClick={() => {
                                        setIsMoveModalOpen(false)
                                        setItemToMove(null)
                                    }}
                                    className={`px-4 py-2 text-white/40 hover:text-white text-xs cursor-pointer transition-colors ${current.fontClass}`}
                                >
                                    {current.modal.cancel}
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* Confirm Prompt Modal */}
                {confirmModal.isOpen && (
                    <CollectionConfirmDialog
                        key={`${confirmModal.title}:${confirmModal.dismissKey || ''}`}
                        title={confirmModal.title}
                        message={confirmModal.message}
                        dismissKey={confirmModal.dismissKey}
                        isUploadConfirmation={isUploadConfirmation}
                        uploadPolicy={uploadPolicy}
                        current={current}
                        onClose={() => setConfirmModal({ ...confirmModal, isOpen: false })}
                        onConfirm={confirmModal.onConfirm}
                    />
                )}
                <AnimatePresence>
                    {showShareToast && (
                        <motion.div
                            key="share-toast"
                            initial={{ opacity: 0, y: -20, scale: 0.9 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -20, scale: 0.9 }}
                            transition={{ duration: 0.2 }}
                            className={`fixed top-24 left-1/2 -translate-x-1/2 z-[200] bg-[#1a1a1a] border border-[#4ea632]/50 text-[#4ea632] px-4 py-2 text-xs shadow-[0_4px_20px_rgba(78,166,50,0.2)] ${current.fontClass}`}
                            onClick={e => e.stopPropagation()}
                        >
                            <div className="flex items-center gap-2">
                                <Icon icon="pixelarticons:check" className="text-sm" />
                                <span>{current.collection.linkCopied}</span>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>

                {(isLoading || isLoadingCollection) && <LoadingPlaceholder current={current} />}

                <div className="shrink-0">
                    <Footer current={current} />
                </div>
        </PageContainer>
    )
}
